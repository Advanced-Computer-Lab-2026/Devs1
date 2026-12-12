# Demand Oracle: forecast formulation (step 1)

Sprint 3 extra feature. Decisions are recorded in
`.claude/skills/demand-oracle-engineer/SKILL.md` ("Decisions recorded", 6 December 2026).
This note defines exactly what step 1 computes, before any code was written.

## Terms

- **Current term** *t₀*: the term returned by `getCurrentActiveAcademicTerm()` (the term in
  session today, otherwise the nearest upcoming one), the same rule the rest of the app
  uses, so it is the term that holds students' CURRENT records and schedules. On the
  evaluation data, today (December 2026, between terms) this is **Winter 2026/2027**.
- **Target term** *t*: the first term that starts after *t₀* (by `termStartDate`).
  On the evaluation data: **Spring 2026/2027**.
- **Cut-off**: only academic records of terms ordered **at or before** *t₀* are used
  (ordered by academic year, then season Winter < Spring < Summer; never by `createdAt`).
  Records of *t* or later are ignored (no leakage).

## Projected semester

Students' `currentSemester` is their semester in *t₀*. Winter and Spring are regular
semesters; Summer is not. So for the target term:

  projectedSemester(i, t) = currentSemester(i) + 1 if *t* is Winter or Spring and *t₀* is a
  different regular term; + 0 if *t* is Summer.

## Who needs course *c* in term *t*

Population: active students (`enrollmentStatus = ACTIVE`), both NORMAL and ADVISING
(decision 2). For each student *i*, the curriculum is `Course.find({ majors: major_i })`
and the remaining courses come from the same rules as the academic-history page (shared
helper, see below): not COMPLETED, not CURRENT, electives only when an unsuccessful attempt
must be recovered.

Student *i* is counted for a non-elective course *c* when all hold:
1. *c* is remaining for *i*;
2. season(*t*) ∈ `offeringSeasons(c)`;
3. no APPROVED mandatory-course removal exists for (*i*, *c*);
4. one reason applies (first match wins, so each student has exactly one reason):
   - **graduation-plan**: *i* has a SUBMITTED / ACCEPTED / EXIT_EXAM_APPROVED plan that
     places *c* in *t* and not via exit exam;
   - (a plan that places *c* in a different term, or via exit exam, removes *c* from *i*'s
     demand for *t*). A plan decides only the courses it lists; this also covers electives
     and courses outside *i*'s remaining list, provided *c* is not passed or in progress;
   - **retake**: *c*'s latest attempt is FAILED or UNATTENDED;
   - **moving-up**: semester(*c*, major_i) ≤ projectedSemester(*i*, *t*) and every
     prerequisite of *c* is COMPLETED or CURRENT.

Electives are a pool, not individual requirements (the curriculum has Elective I and II per
semester 9 and 10). The data does not say which elective a student will choose, so
electives are **not** forecast per course. Instead an **elective pool** row per semester
reports the students who reach that semester in *t* and the seats they need
(2 per student), compared with the seats of all elective offerings in *t*. Elective
retakes (an elective with a failed attempt) are counted per course like any retake.

## Probability and range (uncertainty)

Each counted pair (*i*, *c*) gets a probability p that *i* actually needs *c* in *t*:
- graduation-plan, retake: **p = 1** (decided or mandatory);
- moving-up: **p = Π r(q)** over prerequisites *q* that are still CURRENT, where r(q) is the
  historical first-attempt pass rate of *q*: among REGULAR attempts of *q* in terms before
  *t₀*, the share that is COMPLETED. If *q* has fewer than 5 historical attempts, the overall
  first-attempt pass rate of all courses is used instead (stated in the breakdown).
  With no CURRENT prerequisite, p = 1.

Demand D(c, t) = Σ Bernoulli(p_i). Assuming independence between students:

  E[D] = Σ p_i,  Var[D] = Σ p_i (1 − p_i).

The distribution is computed **exactly** (Poisson-binomial, dynamic programming, O(n²); n is
at most a few hundred). The 90% range is the 5th to 95th percentile; the 75th and 90th
percentiles are also returned for the later capacity step (decision 7). With every p = 1 the
range collapses to a single number.

## Breakdown

Per course: totals per reason, per student type (NORMAL / ADVISING), the list of counted
students with their reason and p, and the pass rates used. The reason counts add up exactly
to the number of counted students.

## Seats (for display only in step 1)

Seats offered in *t* per component = Σ `maximumCapacity` of that component's groups across
the course's offerings in *t*, published or not (the publication status is shown). Group
recommendations are step 3, not step 1.

## Assumptions and limits (stated on the page)

- Students are assumed to continue to the next semester (no drop-out data).
- Independence between students is assumed for the range.
- Pass rates come from small samples; ranges for courses with few students are wide.
- A student currently taking *c* who fails it is not counted for *t*, because the courses
  are offered once a year plus Summer; that retake shows up in a later forecast.

# Step 2: accuracy backtest

`GET /api/demand-oracle/backtest` (Administrator only, read-only) answers "how accurate would
the forecast have been?" without waiting for the next term.

## Protocol (rolling origin, never shuffled across time)

For every term *T* up to the current term that has REGULAR results and a term before it:
- **As-of term** *a* = the term just before *T* in academic order.
- **Known at the cut-off**: records of terms before *a* as stored; records of *a* shown as
  *in progress* (status CURRENT, grade hidden, makeups of *a* dropped). Nothing from *T* or
  later is used.
- **Population**: students with a REGULAR record in *T* (any enrolment status today).
  Drop-out is therefore not measured.
- **Semester in *T***: `currentSemester` minus the regular (Winter/Spring) terms after *T* up to
  the current term. Students for whom this is below 1 are excluded and counted.
- Graduation plans and course removals are left out (no decision date is stored).
- **Actual** D(c, T) = distinct population students with a REGULAR record of *c* in *T*.
  Electives are compared as a pool (seats), not per course.

## Models compared

| | Model |
|---|---|
| B0 | Same season last year: students who took *c* then (only where that term exists) |
| B1 | Oracle rule, every counted student certain |
| B2 | Oracle forecast with pass-rate probabilities: expected value and 90% range |

Metrics per cut-off and pooled: MAE, WAPE = Σ|D̂−D| / ΣD, bias = Σ(D̂−D) / ΣD (positive =
over-forecast), and for B2 the share of courses whose actual value falls in the 90% range.
B0 is compared with B1/B2 only on the cut-offs where B0 exists.

# Step 3: group counts

`GET /api/demand-oracle/recommendations?level=mean|p75|p90` (Administrator only, read-only,
default `p90`) recommends how many groups to offer next term.

## Formulation

For course *c*, component *k* ∈ {lecture, tutorial, lab} (those with hours > 0) and major *m*
(groups are numbered per major):

  minimise n  subject to  n · s(c,k,m) ≥ D_q(c,m),  n ∈ ℤ≥0

where D_q is the demand of major *m* at the chosen level (expected value, 75th or 90th
percentile) and *s* is the group size. No constraint links different courses, components or
majors (rooms and instructors are not modelled; slots are step 4), so the problem separates
and the optimum is **n\* = ⌈D_q / s⌉** (0 when D_q = 0). A test checks it against brute force.
No solver is used.

## Inputs taken from the data (nothing invented)

- **Existing groups**: distinct (major, group number) of that component in the next term's
  offerings; a group meeting twice a week is stored as two rows and counts once. Cancelled
  offerings count as no groups. Groups without a major (older offerings) mean the component is
  planned for all majors together.
- **Group size**, first match wins: the course's groups of that component next term (same
  major first, then any major);
  else the course's groups of that component in the latest earlier term; else the most common
  size of that component across all offerings (each offering's groups counted separately). No size → status `NO_GROUP_SIZE`, no number.
- **Result per row**: recommended groups, change = recommended − existing, and status `ADD`,
  `ENOUGH` or `MORE_THAN_NEEDED` (reported only; nothing is removed or created).
- **Electives**: pool seats needed vs elective lecture seats offered → `seatsShort`.

Tutorial and lab groups are counted from demand and not tied to particular lecture groups.

Step 3 also corrected step 1's seat summary, which counted each weekly row as a group.

# Step 4: suggested clash-free slots

Code: `server/src/services/demandOracle/slots.js` (pure). Tests:
`server/scripts/tests/testDemandOracleSlots.js` (hand-computed and brute force) and the
API check in `testDemandOracleForecast.js`. Shown in the "Suggested time" column of the
Groups to offer tab, for rows whose status is ADD.

## Formulation

For each group to add of course c, component k, major m:

- **Candidate slots**: the allowed time pairs in `constants/slotTimes.js` on every day the
  next term's offerings already use (no day or time is invented).
- **Meetings per week** w: how often this course's existing groups of component k meet
  (most common), else 1. A suggestion is w meetings on different days.
- **Students**: the forecast's students who may need c (major m), each with chance p_s(c).
- **Hard clash** for student s at meeting set S: some course c' that s may need next term
  (or another component of c) has groups for s's major and every one of them meets during
  S, so s could not attend c' at all. Parallel groups are alternatives: overlapping one of
  them is not a clash.
- **Objective** (lexicographic): minimise Σ_s p_s(c) · max p_s(c') over the courses c'
  that clash; then the number of groups of major m already meeting in that slot (spreads
  the timetable); then day (Saturday first) and time.

Search: the candidate set is small (≤ 7 days × 5 times), so every slot is scored; for w > 1
the meetings are chosen greedily (best first meeting, then the best on another day). When
several groups are added, each placed group counts as busy for the next one.

## Limits (stated on the page)

- Rooms and instructors are not modelled, so they are not checked.
- The check is per course (a necessary condition): a student who needs two other courses
  could, in rare cases, still be unable to combine them with the new group.
- Biweekly groups are treated as weekly (cautious: it can only overstate a clash).
- Next term's standard timetables do not exist yet in the evaluation data, so clashes come
  from the next term's offerings and the forecast, not from study-group templates.

# Step 5: what-if simulator

Code: `server/src/services/demandOracle/simulate.js` (pure) plus optional inputs to the
existing steps: `forecastDemand(dataset, { passRateChange })` and
`recommendGroups({ ..., groupSizes })`; both default to the unchanged behaviour. API:
`GET /api/demand-oracle/what-if` (Administrator only). Tests:
`server/scripts/tests/testDemandOracleWhatIf.js` (pure) and the what-if checks in
`testDemandOracleForecast.js` (hand-computed, validation, roles, read-only). Shown in the
"What if" tab.

## Scenario

| Input | Range | Effect |
|---|---|---|
| `passRateChange` | -30..+30 points (whole) | every first-attempt pass rate r becomes min(1, max(0, r + Δ/100)); only "moving up" chances change (retakes and plans are certain) |
| `lectureSize`, `tutorialSize`, `labSize` | 1..500 seats (whole) | replaces the group size taken from offerings, for every course |
| `level` | mean / p75 / p90 | the caution level used for both runs |

At least one change is required. The data is loaded once; the forecast and group counts
run on it as it is (baseline) and with the changes (scenario). Rows (course, part, major)
whose students at the chosen level, group count or status differ are listed, largest
change in groups first; totals compare expected students, groups to add, rows needing
more groups and groups more than needed. Deterministic (no random numbers), read-only.

Hand check (fixture): DMET 301's pass rate 0.8 at -30 points becomes 0.5, so DMET 401's
chances [1, 0.8, 0.8] become [1, 0.5, 0.5] and its expected students 2.6 -> 2.0; at +30 the
rate is kept at 100% and every chance is 1 (expected 3).

On the evaluation data the overall first-attempt pass rate is 98%, so pass-rate scenarios
move expected students (527.6 -> 494.4 at -20 points) without changing group counts;
group-size scenarios change counts directly.
