import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";

import SourceChip from "@/app/(components)/SourceChip";
import { getSessionString } from "@/app/utils";
import { formatDateShort } from "@/lib/dates";
import type { AttendanceBranch, AttendanceMark } from "@/lib/attendance-records";
import { SESSION_LABEL, pageMetadata } from "@/lib/seo";
import { getSessionAttendance, type AttendanceRegister } from "@/server/attendance";

import contactStyles from "../contact/contact.module.css";
import styles from "./attendance.module.css";

// Cached (ISR), like /contact: sync expires it through the archive cache tag.
export const revalidate = 3600;

export const metadata: Metadata = pageMetadata({
  title: "Attendance",
  description:
    `Meeting-by-meeting attendance for the ${SESSION_LABEL} of the SGA: ` +
    "the Executive Board, the Senate's general body meetings and standing " +
    "committees, and the Judiciary, as recorded on the attendance sheet.",
  path: "/attendance",
});

const BRANCHES: { branch: AttendanceBranch; title: string }[] = [
  { branch: "executive", title: "Executive" },
  { branch: "legislative", title: "Legislative" },
  { branch: "judiciary", title: "Judiciary" },
];

const MARK_LABELS: Record<AttendanceMark, { short: string; label: string }> = {
  present: { short: "✓", label: "Present" },
  excused: { short: "E", label: "Excused" },
  unexcused: { short: "U", label: "Unexcused" },
  "half-excused": { short: "½E", label: "Half excused" },
  "half-unexcused": { short: "½U", label: "Half unexcused" },
  incentive: { short: "I", label: "Attendance incentive used" },
};

const MARK_CLASSES: Record<AttendanceMark, string> = {
  present: styles.present!,
  excused: styles.excused!,
  unexcused: styles.unexcused!,
  "half-excused": styles.excused!,
  "half-unexcused": styles.unexcused!,
  incentive: styles.incentive!,
};

function SectionLabel({ number, title }: { number: string; title: string }) {
  return (
    <div className={`${contactStyles.sectionLabel} ${styles.sectionLabel}`}>
      <span>{number}</span>
      <h2>{title}</h2>
    </div>
  );
}

function formatTotal(value: number | null) {
  return value === null ? "–" : String(value);
}

export default async function Attendance() {
  const attendance = await getSessionAttendance();
  const session = getSessionString();
  const { source } = attendance;
  const modified = source?.modified ? formatDateShort(new Date(source.modified)) : null;

  return (
    <main className={contactStyles.page}>
      <header className={contactStyles.pageHeader}>
        <p>The {session} session</p>
        <div>
          <h1>Attendance</h1>
          <p>Who was at each meeting, body by body, as the {session} attendance sheet records it.</p>
        </div>
      </header>

      {!source ? (
        <section className={styles.chapter}>
          <p className={contactStyles.emptyState}>No {session} attendance sheet is on file yet.</p>
        </section>
      ) : (
        <>
          <section className={`${styles.chapter} ${styles.intro}`}>
            <p className={contactStyles.sourceNote}>
              Read from <Link href={source.href} prefetch={false}>{source.title}</Link>
              {modified && `, last edited ${modified}`}. Each table is one tab of that
              sheet; a meeting appears once anyone is marked for it. The excused and
              unexcused totals are the sheet&apos;s own, which count half absences and
              incentives as the bylaws do.
            </p>
            <Legend />
          </section>

          {BRANCHES.map(({ branch, title }, index) => {
            const registers = attendance.registers.filter((register) => register.branch === branch);
            if (registers.length === 0) return null;
            return (
              <section className={styles.chapter} key={branch}>
                <SectionLabel number={String(index + 1).padStart(2, "0")} title={title} />
                {registers.map((register) => (
                  <Register key={register.key} register={register} source={source} />
                ))}
              </section>
            );
          })}
        </>
      )}
    </main>
  );
}

function Legend() {
  return (
    <ul className={styles.legend} aria-label="Key">
      {(Object.keys(MARK_LABELS) as AttendanceMark[]).map((mark) => (
        <li key={mark}>
          <span className={`${styles.mark} ${MARK_CLASSES[mark]}`} aria-hidden="true">
            {MARK_LABELS[mark].short}
          </span>
          {MARK_LABELS[mark].label}
        </li>
      ))}
      <li>
        <span className={`${styles.mark} ${styles.blank}`} aria-hidden="true">·</span>
        Nothing recorded
      </li>
    </ul>
  );
}

function Register({
  register,
  source,
}: {
  register: AttendanceRegister;
  source: { href: string; title: string };
}) {
  const columns = 3 + register.meetings.length;

  return (
    <section className={styles.register} id={register.key.replace(":", "-")}>
      <header className={styles.registerHeader}>
        <h3>{register.label}</h3>
        <p>
          {register.meetings.length === 0
            ? "No meetings recorded yet"
            : `${register.meetings.length} meeting${register.meetings.length === 1 ? "" : "s"} recorded`}
          {" · "}
          {register.rows.length} member{register.rows.length === 1 ? "" : "s"}
          <SourceChip
            mini
            className={styles.chip}
            citation={{
              documentTitle: source.title,
              quote: `The “${register.tab}” tab.`,
              href: source.href,
              orphaned: false,
            }}
          />
        </p>
      </header>

      <div className={styles.scroller} tabIndex={0} role="region" aria-label={`${register.label} attendance`}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col" className={styles.nameCell}>Member</th>
              <th scope="col" className={styles.total} title="Total excused absences">Exc.</th>
              <th scope="col" className={styles.total} title="Total unexcused absences">Unexc.</th>
              {register.meetings.map((meeting, index) => (
                <th scope="col" className={styles.meeting} key={`${meeting}-${index}`}>
                  {meeting}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {register.rows.map((row, rowIndex) => {
              const previous = rowIndex > 0 ? register.rows[rowIndex - 1]!.group : null;
              const heading = row.group !== previous ? row.group : null;
              return (
                <Fragment key={`${row.name}-${rowIndex}`}>
                  {heading && (
                    <tr className={styles.groupRow}>
                      <th scope="colgroup" colSpan={columns}>
                        <span className={styles.groupLabel}>{heading}</span>
                      </th>
                    </tr>
                  )}
                  <tr>
                    <th scope="row" className={styles.nameCell}>
                      {row.id ? (
                        <Link href={`/documents?mode=find&person=${row.id}`} prefetch={false}>
                          {row.name}
                        </Link>
                      ) : (
                        <span>{row.name}</span>
                      )}
                      {row.position && <small>{row.position}</small>}
                    </th>
                    <td className={styles.total}>{formatTotal(row.excused)}</td>
                    <td className={`${styles.total} ${row.unexcused ? styles.flagged : ""}`}>
                      {formatTotal(row.unexcused)}
                    </td>
                    {row.marks.map((mark, index) => (
                      <td className={styles.meeting} key={index}>
                        {mark ? (
                          <span className={`${styles.mark} ${MARK_CLASSES[mark]}`} title={MARK_LABELS[mark].label}>
                            <span aria-hidden="true">{MARK_LABELS[mark].short}</span>
                            <span className={styles.visuallyHidden}>{MARK_LABELS[mark].label}</span>
                          </span>
                        ) : (
                          <span className={`${styles.mark} ${styles.blank}`} title="Nothing recorded">
                            <span aria-hidden="true">·</span>
                            <span className={styles.visuallyHidden}>Nothing recorded</span>
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
