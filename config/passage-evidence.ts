/** A historical PDF has no surviving hyperlinks. Its agenda links this file
 * as "Affirmative Action Resolution"; its official minutes record approval. */
export const REVIEWED_PASSAGE_EVIDENCE = [{
    legislationFileId: "1nI7x9ozTYTFgOECWW5e21JxFovZts_w9cAYU4pPMOF0",
    minutesFileId: "1cB5HB8ZxL08Z4ONNzlH0oyW0TfpIf01I",
    quote: `a. Affirmative Action Resolution- Senator Nayshawn and Senator
Cynthia
i. Naqvi said that they met with the advisors a couple of
times. The SGA will go over the edits, and then the Senate
will discuss.
ii. Black Caucus Chair Nayshawn Ferebee said that some
parts were removed to shorten the resolution and keep it
focused.
iii. Hispanic/Latinx Caucus Chair Cynthia Hidalgo combined
the sections to condense from nine pages to six pages.
iv. Naqvi asked to allocate a few minutes for the SGA
members to read through it. She asked if the Senate feels
confident to discuss this resolution today.
v. The motion to vote passed. Then, the motion to approve
also passed.`,
}] as const;

/** User-confirmed adoption and passage date (confirmed 2026-10-15),
 * distinct from machine-read vote evidence.
 * Its "100% voted" line alone is not evidence of adoption or unanimity. */
export const CONFIRMED_RESOLUTION_PASSAGE = [{
    legislationFileId: "1ze1tTgXIUzN3ErSRL4cnGa-KYFyuEB7cAUSM0rWPagk",
    minutesFileId: "1pwXD1WNdPYbHdu_2qbFjLh2ElbToOOPiTAwx-q1jya4",
    passedOn: "2023-09-05",
}] as const;

/** User-confirmed on 2026-10-25. The minutes record a motion and abstention
 * but omit an explicit outcome; the voting register has no final result.
 * Keep this confirmation separate from machine-read passage evidence. */
export const CONFIRMED_BILL_PASSAGE = [{
    legislationFileId: "1sK0Q2N8sjJ-WJNFAgwaZHAtxAPUzyB2x5b36m3XP7qM",
    passedOn: "2026-10-20",
}, {
    // User-confirmed on 2026-12-01. S.B.114.11.17.26-1, the Constituency Cafe
    // Funding Bill, passed 2026-11-17. The 11/17 minutes record it discharged
    // to second reading and a failed amendment, but no final vote; the voting
    // register has no row for it.
    legislationFileId: "1-xf2T5Cs-D27QDaRFIiVE__CBv5fn6jqZLC4Npm2tI8",
    passedOn: "2026-11-17",
}, {
    // User-confirmed on 2026-12-01. SGA-B-2021.08, the Lottery for Diverse
    // Perspectives Bill. Its enactment line reads "The Bill hereby PASSES by
    // a vote of 25 to 0 with 0 abstentions"; no voting register or minutes
    // in the archive record the vote. Dated by the day the bill says it was
    // considered, the 1st of December 2020.
    legislationFileId: "1w0o9QrY_JvjEKB_baT0DHz84srUiVEWg",
    passedOn: "2020-12-01",
}] as const;

/** User-confirmed on 2026-11-21. S-B.114.09.01.26-4, the Clarifying
 * Legislative Roles and Processes Act, passed. The 114th Bill Voting Records
 * summary says Passed and second reading says Adopted on 2026-09-08, then
 * Tabled on 2026-09-15. That later cell is not the Senate's result. History
 * treats this file as passed. Other surfaces still follow billVoteDecision. */
export const CONFIRMED_HISTORY_PASSAGE = [{
    legislationFileId: "1bTvh4LaIvFiHSudl3pKimPpEYjbloTs2Y5NP-S0dCiI",
}] as const;
