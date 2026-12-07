--------------------------- MODULE OfflineReplay ---------------------------
(***************************************************************************)
(* Compound's upload outbox and the server's sync endpoint, for the promise *)
(* "an offline replay never creates a duplicate set" (PRD section 5).       *)
(*                                                                         *)
(* Two devices finish or edit workouts offline. Each queued change is      *)
(* uploaded in batches that can be lost on the way, lost on the way back   *)
(* (a timeout, a killed app), sent again while the first copy is still in  *)
(* flight, or failed by the server part-way (a deadlock or a timeout). The *)
(* server applies a batch in one transaction, one change at a time. Each   *)
(* device also downloads the server's workouts into its own copy, which a  *)
(* queued row uploads as it is when sent.                                  *)
(*                                                                         *)
(* Code each action stands for:                                            *)
(*   Finish   apps/mobile/src/localDatabase/migrations/0006-workout-       *)
(*            download.ts (the trigger writes the outbox row with the      *)
(*            finished workout, as 0004's did)                             *)
(*   Send     apps/mobile/src/sync/syncRunner.ts pass() and its upload;    *)
(*            the body is workoutSyncKind.load, the device's copy now      *)
(*   Answer   syncRunner.ts settle()                                       *)
(*   Begin, Step, Abort, Commit                                            *)
(*            apps/server/src/sync/applyChanges.ts (the withUser           *)
(*            transaction, the per-person upload lock, CLAIM, kind write,  *)
(*            which errors fail the batch)                                 *)
(*   the write in Step                                                     *)
(*            apps/server/src/workouts/workoutStore.ts workoutKind: delete *)
(*            the workout's exercises (their sets go by cascade), then     *)
(*            insert the body's sets under the key (user_id, id)           *)
(*   Fetch    apps/server/src/sync/pullChanges.ts (one statement reads     *)
(*            each winning change with the item as stored)                 *)
(*   Receive  syncRunner.ts download() and workoutSyncKind.receive: one    *)
(*            statement that writes the copy unless the outbox holds a     *)
(*            newer change to it (outbox.ts noNewerChangeHere), and that   *)
(*            the trigger skips (from_server = 1), so nothing is queued    *)
(*                                                                         *)
(* Each flag is TRUE for the code as it is; each cfg in broken/ turns one  *)
(* off to show the invariant it guards failing.                            *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets, Sequences, TLC

CONSTANTS
    ClaimIsConditional,    \* CLAIM's where (changed_at, change_key) < excluded
    ClaimLocks,            \* CLAIM is one statement holding the sync_versions row lock to commit
    OneUploadPerPerson,    \* applyChanges takes the person's advisory lock before its first CLAIM, held to commit
    DeleteBeforeInsert,    \* workoutKind.write deletes the workout's exercises first
    SetIdIsPrimaryKey,     \* workout_sets primary key (user_id, id)
    KeepRowsUntilAnswered, \* the runner removes a row only on the server's answer
    ReceiveGuard,          \* receive writes only where noNewerChangeHere holds
    OutboxClearsHeld,      \* trigger sync_outbox_unholds: a new outbox row clears the item's sync_held record
    MaxSends,              \* bound on uploads, so the state space is finite
    MaxFetches             \* bound on downloaded pages

Devices == {"phone", "tablet"}
Items   == {"A", "B"}
None    == "none"

\* Each change is one queued outbox row. Rank stands for (changedAt, key), the
\* pair CLAIM compares. a2 is a later edit of workout A made on the tablet: it
\* keeps set s1 and drops s2.
Changes   == {"a1", "a2", "b1"}
ItemOf    == [c \in Changes |-> IF c = "b1" THEN "B" ELSE "A"]
DevOf     == [c \in Changes |-> IF c = "a2" THEN "tablet" ELSE "phone"]
Rank      == [c \in Changes |-> IF c = "a2" THEN 2 ELSE 1]
SetsOf    == [c \in Changes |-> CASE c = "a1" -> {"s1", "s2"}
                                 [] c = "a2" -> {"s1"}
                                 [] c = "b1" -> {"s3"}]
SetIds    == {"s1", "s2", "s3"}
ItemOfSet == [s \in SetIds |-> IF s = "s3" THEN "B" ELSE "A"]

Newer(c, v) == v = None \/ Rank[c] > Rank[v]

\* A batch is applied in item order (applyChanges sorts by kind and itemId).
ItemOrder == [i \in Items |-> IF i = "A" THEN 1 ELSE 2]

RECURSIVE SortedSeq(_)
SortedSeq(S) == IF S = {} THEN << >>
                ELSE LET c == CHOOSE x \in S : \A y \in S : ItemOrder[ItemOf[x]] <= ItemOrder[ItemOf[y]]
                     IN <<c>> \o SortedSeq(S \ {c})

VARIABLES
    made,      \* changes finished or edited on their device so far
    pending,   \* device -> outbox rows still waiting
    rejected,  \* device -> outbox rows the server rejected (kept, not retried)
    requests,  \* uploads on their way to the server
    answers,   \* answers on their way back
    txs,       \* server transactions in progress, by request id
    versions,  \* sync_versions, committed: item -> winning change
    stored,    \* workout_sets, committed: set id -> number of rows
    seen,      \* changes the server has committed an answer for
    sends,
    local,     \* device -> item -> the change whose content its copy holds
    fetched,   \* device -> downloaded pages not yet stored: [item, v]
    fetches,
    held       \* device -> item -> the change its copy is recorded as holding (sync_held)

vars == <<made, pending, rejected, requests, answers, txs, versions, stored, seen, sends, local, fetched, fetches, held>>

\* Most actions leave the device copies and downloads alone.
Quiet == UNCHANGED <<local, fetched, fetches, held>>

\* The newer of two changes (None is older than any).
Later(a, b) == IF a = None THEN b ELSE IF b = None THEN a ELSE IF Rank[b] > Rank[a] THEN b ELSE a

Init ==
    /\ made = {}
    /\ pending = [d \in Devices |-> {}]
    /\ rejected = [d \in Devices |-> {}]
    /\ requests = {}
    /\ answers = {}
    /\ txs = [r \in {} |-> 0]
    /\ versions = [i \in Items |-> None]
    /\ stored = [s \in SetIds |-> 0]
    /\ seen = {}
    /\ sends = 0
    /\ local = [d \in Devices |-> [i \in Items |-> None]]
    /\ fetched = [d \in Devices |-> {}]
    /\ fetches = 0
    /\ held = [d \in Devices |-> [i \in Items |-> None]]

\* The device's copy becomes the edit, and its outbox row is written by the same statement.
Finish(c) ==
    /\ c \notin made
    /\ made' = made \cup {c}
    /\ pending' = [pending EXCEPT ![DevOf[c]] = @ \cup {c}]
    /\ local' = [local EXCEPT ![DevOf[c]][ItemOf[c]] = c]
    \* The sync_outbox_unholds trigger (0007-sync-download-state.ts): the new row clears the item's held record.
    /\ held' = IF OutboxClearsHeld THEN [held EXCEPT ![DevOf[c]][ItemOf[c]] = None] ELSE held
    /\ UNCHANGED <<rejected, requests, answers, txs, versions, stored, seen, sends, fetched, fetches>>

\* Several uploads of the same rows can be in flight: a timed-out request still runs
\* on the server while the runner, or the app after a restart, sends the rows again.
\* Each row carries its rank, and the body the device's copy of its item holds now.
Send(d, batch) ==
    /\ sends < MaxSends
    \* download() stores a fetched page before the runner sends or settles anything else.
    /\ fetched[d] = {}
    /\ batch # {} /\ batch \subseteq pending[d]
    /\ requests' = requests \cup {[id |-> sends, dev |-> d, batch |-> batch,
                                   bodies |-> [c \in batch |-> local[d][ItemOf[c]]]]}
    /\ sends' = sends + 1
    /\ pending' = IF KeepRowsUntilAnswered THEN pending ELSE [pending EXCEPT ![d] = @ \ batch]
    /\ UNCHANGED <<made, rejected, answers, txs, versions, stored, seen>>
    /\ Quiet

LoseRequest(r) ==
    /\ requests' = requests \ {r}
    /\ UNCHANGED <<made, pending, rejected, answers, txs, versions, stored, seen, sends>>
    /\ Quiet

Begin(r) ==
    /\ requests' = requests \ {r}
    /\ txs' = txs @@ (r.id :> [dev |-> r.dev, todo |-> SortedSeq(r.batch), bodies |-> r.bodies,
                                held |-> FALSE, locks |-> {},
                                buf |-> [i \in {} |-> None], rows |-> [s \in {} |-> 0],
                                outcomes |-> [c \in {} |-> "none"]])
    /\ UNCHANGED <<made, pending, rejected, answers, versions, stored, seen, sends>>
    /\ Quiet

\* An item's version and rows as a transaction sees them: its own writes, else committed.
VersionIn(t, i) == IF i \in DOMAIN t.buf THEN t.buf[i] ELSE versions[i]
RowsIn(t, s)    == IF s \in DOMAIN t.rows THEN t.rows[s] ELSE stored[s]

\* One change of a transaction: CLAIM, then on a win the kind's write of the row's body,
\* on a savepoint. The first Step also stands for the upload lock taken just before it.
Step(id) ==
    LET t           == txs[id]
        c           == Head(t.todo)
        i           == ItemOf[c]
        body        == SetsOf[t.bodies[c]]
        wins        == ~ClaimIsConditional \/ Newer(c, VersionIn(t, i))
        itemSets    == {s \in SetIds : ItemOfSet[s] = i}
        afterDelete == [s \in itemSets |-> IF DeleteBeforeInsert THEN 0 ELSE RowsIn(t, s)]
        conflict    == SetIdIsPrimaryKey /\ \E s \in body : afterDelete[s] > 0
        newRows     == [s \in itemSets |-> afterDelete[s] + (IF s \in body THEN 1 ELSE 0)]
        outcome     == IF ~wins THEN "stale" ELSE IF conflict THEN "rejected" ELSE "applied"
    IN
    /\ t.todo # << >>
    \* Another upload holding the person's lock makes this one wait for it to end.
    /\ OneUploadPerPerson => \A o \in DOMAIN txs \ {id} : ~txs[o].held
    \* Another transaction holding this item's row lock makes this CLAIM wait for it to end.
    /\ ClaimLocks => \A o \in DOMAIN txs \ {id} : i \notin txs[o].locks
    /\ txs' = [txs EXCEPT ![id] =
                 [t EXCEPT !.todo     = Tail(t.todo),
                           !.held     = OneUploadPerPerson,
                           !.locks    = IF ClaimLocks /\ wins THEN @ \cup {i} ELSE @,
                           !.buf      = IF outcome = "applied"
                                          THEN [x \in DOMAIN @ \cup {i} |-> IF x = i THEN c ELSE @[x]]
                                          ELSE @,
                           !.rows     = IF outcome = "applied"
                                          THEN [s \in DOMAIN @ \cup itemSets |-> IF s \in itemSets THEN newRows[s] ELSE @[s]]
                                          ELSE @,
                           !.outcomes = @ @@ (c :> outcome)]]
    /\ UNCHANGED <<made, pending, rejected, requests, answers, versions, stored, seen, sends>>
    /\ Quiet

\* A deadlock, serialization failure or timeout: all of it rolls back and the phone gets no answer.
Abort(id) ==
    /\ txs' = [o \in DOMAIN txs \ {id} |-> txs[o]]
    /\ UNCHANGED <<made, pending, rejected, requests, answers, versions, stored, seen, sends>>
    /\ Quiet

Commit(id) ==
    LET t == txs[id] IN
    /\ t.todo = << >>
    /\ versions' = [i \in Items |-> IF i \in DOMAIN t.buf THEN t.buf[i] ELSE versions[i]]
    /\ stored' = [s \in SetIds |-> IF s \in DOMAIN t.rows THEN t.rows[s] ELSE stored[s]]
    /\ seen' = seen \cup DOMAIN t.outcomes
    /\ answers' = answers \cup {[id |-> id, dev |-> t.dev, outcomes |-> t.outcomes]}
    /\ txs' = [o \in DOMAIN txs \ {id} |-> txs[o]]
    /\ UNCHANGED <<made, pending, rejected, requests, sends>>
    /\ Quiet

LoseAnswer(a) ==
    /\ answers' = answers \ {a}
    /\ UNCHANGED <<made, pending, rejected, requests, txs, versions, stored, seen, sends>>
    /\ Quiet

\* settle(): applied and stale rows go, rejected ones stay. An applied or stale row is then recorded as held
\* (sync_held, if newer), unless the item still has an outbox row (held.record's condition in downloadState.ts).
Answer(a) ==
    LET settled  == {c \in DOMAIN a.outcomes : a.outcomes[c] \in {"applied", "stale"}}
        refused  == {c \in DOMAIN a.outcomes : a.outcomes[c] = "rejected"}
        d        == a.dev
        rowsLeft == (pending[d] \ (settled \cup refused)) \cup (rejected[d] \cup (refused \ settled))
    IN
    /\ fetched[d] = {}
    /\ answers' = answers \ {a}
    /\ pending' = [pending EXCEPT ![d] = @ \ (settled \cup refused)]
    /\ rejected' = [rejected EXCEPT ![d] = @ \cup (refused \ settled)]
    /\ held' = [held EXCEPT ![d] =
                  [i \in Items |-> IF (\E c \in settled : ItemOf[c] = i) /\ ~(\E r \in rowsLeft : ItemOf[r] = i)
                                     THEN Later(held[d][i], CHOOSE c \in settled : ItemOf[c] = i)
                                     ELSE held[d][i]]]
    /\ UNCHANGED <<made, requests, txs, versions, stored, seen, sends, local, fetched, fetches>>

\* A download reads an item's committed winner in one statement; the device stores it later.
Fetch(d, i) ==
    /\ fetches < MaxFetches
    /\ versions[i] # None
    /\ fetched' = [fetched EXCEPT ![d] = @ \cup {[item |-> i, v |-> versions[i]]}]
    /\ fetches' = fetches + 1
    /\ UNCHANGED <<made, pending, rejected, requests, answers, txs, versions, stored, seen, sends, local, held>>

\* Stores a downloaded version in the device's copy, unless the device holds a newer change
\* to the item that the server hasn't taken (queued or rejected), or its copy is recorded as
\* holding this change or a newer one (sync_held). Queues nothing; a store is recorded as held.
Receive(d, p) ==
    LET newerHere == \E c \in pending[d] \cup rejected[d] : ItemOf[c] = p.item /\ Rank[c] >= Rank[p.v]
        heldHere  == held[d][p.item] # None /\ Rank[held[d][p.item]] >= Rank[p.v]
        stores    == ~(ReceiveGuard /\ newerHere) /\ ~heldHere
        noRows    == ~\E c \in pending[d] \cup rejected[d] : ItemOf[c] = p.item
    IN
    /\ fetched' = [fetched EXCEPT ![d] = @ \ {p}]
    /\ local' = IF stores THEN [local EXCEPT ![d][p.item] = p.v] ELSE local
    /\ held' = IF stores /\ noRows THEN [held EXCEPT ![d][p.item] = Later(@, p.v)] ELSE held
    /\ UNCHANGED <<made, pending, rejected, requests, answers, txs, versions, stored, seen, sends, fetches>>

Next ==
    \/ \E c \in Changes : Finish(c)
    \/ \E d \in Devices : \E b \in SUBSET pending[d] : Send(d, b)
    \/ \E r \in requests : LoseRequest(r) \/ Begin(r)
    \/ \E id \in DOMAIN txs : Step(id) \/ Abort(id) \/ Commit(id)
    \/ \E a \in answers : LoseAnswer(a) \/ Answer(a)
    \/ \E d \in Devices, i \in Items : Fetch(d, i)
    \/ \E d \in Devices : \E p \in fetched[d] : Receive(d, p)

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
\* The promise: no set is ever stored twice.
NoDuplicateSet == \A s \in SetIds : stored[s] <= 1

\* A workout's stored sets are exactly its winning change's: no set from a replayed
\* or older upload lingers beside them.
StoredIsWinner ==
    \A i \in Items :
        {s \in SetIds : ItemOfSet[s] = i /\ stored[s] > 0}
            = IF versions[i] = None THEN {} ELSE SetsOf[versions[i]]

\* The stored version is the newest change the server has answered for, so a replay
\* of an older upload never wins over a newer edit.
NewestWins == \A c \in seen : versions[ItemOf[c]] # None /\ Rank[c] <= Rank[versions[ItemOf[c]]]

\* The phone drops a row only once the server holds that change or a newer one.
NothingLost ==
    \A c \in made :
        (c \notin pending[DevOf[c]] /\ c \notin rejected[DevOf[c]])
            => (versions[ItemOf[c]] # None /\ Rank[c] <= Rank[versions[ItemOf[c]]])

\* Once every change is made and nothing is queued, in flight or rejected, the server
\* holds each workout's newest change.
QuiescentSynced ==
    (made = Changes /\ requests = {} /\ answers = {} /\ DOMAIN txs = {}
        /\ \A d \in Devices : pending[d] = {} /\ rejected[d] = {})
      => \A c \in Changes : versions[ItemOf[c]] # None /\ Rank[c] <= Rank[versions[ItemOf[c]]]

\* A download never replaces an edit a device still holds unsent (queued or rejected) with
\* an older one, so the row uploads the edit it was queued for or something newer.
LocalKeepsUnsent ==
    \A d \in Devices : \A c \in pending[d] \cup rejected[d] :
        local[d][ItemOf[c]] # None /\ Rank[local[d][ItemOf[c]]] >= Rank[c]

\* A copy recorded as holding a change really holds it or a newer one, so a download skipped
\* because of the record never leaves the copy behind.
HeldIsTrue ==
    \A d \in Devices : \A i \in Items :
        held[d][i] # None => (local[d][i] # None /\ Rank[local[d][i]] >= Rank[held[d][i]])
=============================================================================
