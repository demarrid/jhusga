import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { getLineage } from "@/server/archive";
import {
  getContributorRolesInUse,
  getDocumentKindsInUse,
  getDocumentPage,
  getOfficesInUse,
  getPeopleInUse,
  getPersonFilterOption,
} from "@/server/documents";
import AiNotice from "@/app/(components)/AiNotice";
import ArchiveSearch from "@/app/(components)/ArchiveSearch";
import { DocumentQueryProvider } from "@/app/(components)/DocumentQuery";
import SyncButton from "@/app/(components)/SyncButton";
import { SESSION_NUMBER, sessionOrdinal } from "@/config/session";
import { manualSyncEnabled } from "@/config/sync";
import { compareNamesBySurname } from "@/lib/contributors";
import { joinFilterValues, parseFilterValues } from "@/lib/document-filters";
import { defaultDocumentSort, parseDocumentSort } from "@/lib/document-sort";
import { documentKindLabel, isDocumentCategory } from "@/lib/kinds";
import { SESSION_LABEL, pageMetadata } from "@/lib/seo";
import { documentListPath, documentPath } from "@/lib/document-path";
import { CORRECTIONS_EMAIL, CORRECTIONS_MAILTO } from "@/lib/site-contact";

import DocumentResults from "./DocumentResults";
import styles from "./documents.module.css";

export const dynamic = "force-dynamic";

// Also bounds the askArchive server action, which reads whole documents with a
// model and runs well past the platform's default limit on broad questions.
export const maxDuration = 60;

const DOCUMENTS_DESCRIPTION =
  "Search Student Government Association records across all sessions, including meeting agendas, minutes, legislation, reports, the Constitution and Bylaws.";

/**
 * A search is worth sharing as a search. The query or kind goes in the title
 * so a pasted link reads as "Senate minutes" rather than as the archive's
 * front page. Only populated categories get their own indexable pages.
 */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; kind?: string | string[]; archive?: string }>;
}): Promise<Metadata> {
  const { q, kind: kindParam, archive } = await searchParams;
  const query = q?.trim();
  // Only a single type names the page; several read as an ordinary search.
  const kinds = parseFilterValues(kindParam);
  const kind = kinds.length === 1 ? kinds[0] : undefined;
  const kindLabel = kind && isDocumentCategory(kind) ? documentKindLabel(kind) : null;
  const scope = archive === "1" ? "the archive" : `the ${SESSION_LABEL}`;

  if (query) {
    return pageMetadata({
      title: `“${query}” · Documents`,
      description: `Documents in ${scope} of the SGA matching “${query}”. ${DOCUMENTS_DESCRIPTION}`,
      path: `/documents?q=${encodeURIComponent(query)}`,
      noIndex: true,
    });
  }

  const all = archive === "1";
  if (kindLabel && kind) {
    const available = await getDocumentKindsInUse(all ? "all" : SESSION_NUMBER);
    return pageMetadata({
      title: `${kindLabel} · ${all ? "All sessions" : SESSION_LABEL}`,
      description: `Browse ${kindLabel} records from ${scope} of the Student Government Association. Search the full text and open individual documents.`,
      path: documentListPath(all, kind),
      noIndex: !available.some(entry => entry.kind === kind),
    });
  }

  return pageMetadata({
    title: all ? "Documents · All sessions" : `Documents · ${SESSION_LABEL}`,
    description: all ? DOCUMENTS_DESCRIPTION :
      `Search the ${SESSION_LABEL} of the Student Government Association for meeting minutes, agendas, bills, resolutions and governing documents.`,
    path: documentListPath(all),
    noIndex: kinds.length > 0,
  });
}

export default async function Documents({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    // A repeated parameter arrives as an array.
    kind?: string | string[];
    person?: string | string[];
    role?: string | string[];
    office?: string | string[];
    archive?: string;
    lineage?: string;
    mode?: string;
    sort?: string;
  }>;
}) {
  const params = await searchParams;
  const { q, archive, lineage, mode, sort: sortParam } = params;
  // Each list filter may carry several values; see lib/document-filters.
  const kind = parseFilterValues(params.kind);
  const person = parseFilterValues(params.person);
  const role = parseFilterValues(params.role);
  const office = parseFilterValues(params.office);

  // The archive is opt-in, so the default listing is current-session law.
  const session = archive === "1" ? "all" : SESSION_NUMBER;
  const hasQuery = Boolean(q?.trim());
  const sort = parseDocumentSort(sortParam, hasQuery);

  const [firstPage, kinds, people, roles, offices, lineageGroup] = await Promise.all([
    getDocumentPage({ query: q, kind, session, personId: person, role, officeId: office, sort }),
    getDocumentKindsInUse(session),
    getPeopleInUse(session),
    getContributorRolesInUse(session),
    getOfficesInUse(session),
    lineage ? getLineage(lineage) : Promise.resolve(null),
  ]);

  // A chosen person with nothing in this session still needs an option, or
  // the URL would filter while the control reads "Anyone".
  const linkedPeople = (
    await Promise.all(
      person
        .filter((id) => !people.some((entry) => entry.id === id))
        .map((id) => getPersonFilterOption(id, session)),
    )
  ).filter((entry) => entry !== null);
  const peopleForFilter = linkedPeople.length
    ? [...people, ...linkedPeople].sort((left, right) => compareNamesBySurname(left.name, right.name))
    : people;
  const activePerson =
    person.length === 1 ? peopleForFilter.find((entry) => entry.id === person[0]) : undefined;

  // A filter with several values still counts once.
  const filterCount = [
    q,
    kind.length,
    person.length,
    role.length,
    office.length,
    archive === "1" ? archive : undefined,
  ].filter(Boolean).length;

  const selectedKind = kind.length === 1 ? kind[0] : undefined;
  const listHeading =
    filterCount === 0
      ? "All documents"
      : `${filterCount} filter${filterCount === 1 ? "" : "s"} applied`;

  const sessionScope =
    session === "all" ? "the archive" : `the ${sessionOrdinal(SESSION_NUMBER)} session`;

  const resultLabel = `${firstPage.total} document${firstPage.total === 1 ? "" : "s"} found in ${sessionScope}`;

  // What the list sends for each further page, and what it is keyed by: any
  // change here is a different list, which starts again from its first page.
  const listSearch = new URLSearchParams(
    Object.entries({
      q,
      kind: joinFilterValues(kind),
      person: joinFilterValues(person),
      role: joinFilterValues(role),
      office: joinFilterValues(office),
      archive: archive === "1" ? "1" : undefined,
      sort: sort === defaultDocumentSort(hasQuery) ? undefined : sort,
    }).filter((entry): entry is [string, string] => Boolean(entry[1])),
  ).toString();

  const emptyMessage = activePerson
    ? `${activePerson.name} is not named in any documents${
        session === "all" ? " in the archive" : ` in the ${sessionOrdinal(SESSION_NUMBER)} session`
      }. Try including past sessions, or choose Anyone above.`
    : // Run `npm run sync` if the archive is empty.
      "No results.";

  // Finding documents is the page's own job, so it opens there; an explicit
  // mode wins so a visitor can still switch tabs without losing active filters.
  const initialSearchMode = mode === "ask" ? "ask" : "find";

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <p>{session === "all" ? "All sessions" : `The ${SESSION_LABEL}`}</p>
        <div>
          <div className={styles.titleRow}>
            {manualSyncEnabled() && <SyncButton />}
            <h1>{selectedKind && isDocumentCategory(selectedKind) ? documentKindLabel(selectedKind) : "Documents"}</h1>
          </div>
          <p>Search meetings, legislation, governing documents, and the public record of the SGA.</p>
        </div>
      </header>

      <div className={styles.archive}>
        {lineageGroup && lineageGroup.members.length > 1 && (
          <section className={styles.lineage}>
            <h2>Every session&apos;s copy of this document</h2>
            <ul>
              {lineageGroup.members.map((member) => (
                <li key={member.id}>
                  <Link href={documentPath(member)}>
                    {/* Standardized titles already include their session number. */}
                    {member.sessionNumber === null ||
                    member.title.includes(sessionOrdinal(member.sessionNumber))
                      ? member.title
                      : `${sessionOrdinal(member.sessionNumber)} session — ${member.title}`}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <DocumentQueryProvider>
          <Suspense>
            <ArchiveSearch
              initialMode={initialSearchMode}
              query={q}
              kind={kind}
              person={person}
              role={role}
              office={office}
              archive={archive === "1"}
              kinds={kinds}
              people={peopleForFilter}
              roles={roles}
              offices={offices}
            />
          </Suspense>

          <details className={styles.browse}>
            <summary>Browse documents by type</summary>
            <nav aria-label="Document types">
              <Link prefetch={false} href="/documents">All types · {SESSION_LABEL}</Link>
              <Link prefetch={false} href={documentListPath(true)}>All types · All sessions</Link>
              {kinds.map(({ kind, count }) => (
                <Link key={kind} prefetch={false} href={documentListPath(session === "all", kind)}>
                  {documentKindLabel(kind)} ({count})
                </Link>
              ))}
            </nav>
          </details>
          <section className={styles.catalogue} aria-labelledby="document-list-heading">
            <div className={styles.catalogueHeading}>
              <div>
                <span>Browse the record</span>
                <h2 id="document-list-heading">{listHeading}</h2>
              </div>
              <p>{resultLabel}</p>
            </div>
            {person.length > 0 && (
              // Names are matched to people automatically, so a filter by person
              // can include a namesake or miss a record; say so where it is used.
              <p className={styles.personNote}>
                Names are matched to people automatically and can be wrong. To report a
                wrong match, email{" "}
                <a href={CORRECTIONS_MAILTO}>{CORRECTIONS_EMAIL}</a>.
              </p>
            )}

            {/* The line under each title is the document's AI restatement
                (lib/summarize.ts), not the SGA's words. */}
            <AiNotice subject="The summary under each title" />

            <DocumentResults
              key={listSearch}
              initial={firstPage}
              search={listSearch}
              sort={sort}
              hasQuery={hasQuery}
              emptyMessage={emptyMessage}
              chipPeople={people.map((entry) => entry.id)}
            />
          </section>
        </DocumentQueryProvider>
      </div>
    </div>
  );
}
