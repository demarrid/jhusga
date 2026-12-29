import { Fragment, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";

import { reflowRuns } from "@/lib/hard-wraps";
import { runsText, type Block, type InlineRun, type TableRow } from "@/lib/render";
import styles from "@/app/documents/document-detail.module.css";
import { billTitlePage, presentBill, ruledSignatureCards, type BillHeaderImage, type BillTitleLine, signatureCards, signatureIdentity, TRANSMITTAL, transmittalRecipients } from "@/lib/bill-presentation";

/**
 * Renders a parsed document with its cited passages highlighted.
 *
 * All of the parsing happens in lib/render, which keeps every run tied to the
 * offsets it came from; this file only decides what each block looks like.
 *
 * Anchors are plain `id`s, so linking to #annotation-<id> from a SourceChip
 * scrolls here and the :target rule emphasises the passage -- no client JS.
 */
/**
 * `passed` shows the seal on a bill's title page, and only where the bill
 * itself carries one: a bill that has not passed shows none, even where its
 * author pasted one into the template, and the site never adds the SGA's seal
 * to a document that lacks it. The seal is the SGA's mark, reproduced only as
 * part of its own record (see /terms).
 */
export default function DocumentViewer({ blocks, passed = false }: { blocks: Block[]; passed?: boolean }) {
    const bill = presentBill(blocks);
    blocks = bill.blocks;
    const seals: BillHeaderImage[] = passed ? bill.images.filter(image => !image.marker) : [];
    // Some title pages export each centered line as a separate paragraph.
    // Group only the opening institutional title; preserve each run and ID.
    const title: Extract<Block, { kind: "paragraph" }>[] = [];
    let titleLength = 0;
    for (const block of blocks.slice(0, 6)) {
        if (block.kind !== "paragraph" || block.clause) break;
        title.push(block);
        const runs = title.flatMap((part, index) => index === 0
            ? part.runs
            : [{ text: "\n", bold: false, italic: false, strike: false, href: null, annotationId: null, anchor: false }, ...part.runs]);
        if (!isLetterhead(runs) || !/student government association/i.test(runsText(runs))) continue;
        if (/johns hopkins university$/i.test(runsText(runs).trim())) titleLength = title.length;
    }
    return (
        <article className={styles.viewer}>
            {bill.header.length > 0 && (
                <header className={styles.billHeader}>
                    {seals.map((image, index) => image.seal
                        // A clean copy of the seal the letterhead embeds (lib/seal.ts).
                        ? <Image key={index} src="/archive/sga-seal.png" alt="Seal of the Student Government Association"
                            width={128} height={128} className={styles.billSeal} />
                        // Any other seal, such as the older gold one, is kept as embedded.
                        // eslint-disable-next-line @next/next/no-img-element
                        : <img key={index} src={image.src} width={image.width} height={image.height} alt={image.alt}
                            className={styles.billSeal} loading="lazy" />)}
                    {titlePageGroups(billTitlePage(bill.header)).map((group, groupIndex) => {
                        const lines = group.map((line, index) => (
                            <div key={index} id={line.sectionId} data-bill-line={line.role}
                                data-continued={line.role === "credit" && !line.label.length && index > 0 ? "" : undefined}
                                className={line.sectionId ? styles.sectionAnchor : undefined}>
                                {line.label.length > 0 && <span className={styles.billCreditLabel}>{renderRuns(line.label, false)}</span>}
                                {renderRuns(line.runs, false)}
                            </div>
                        ));
                        // The credits and reading sit together under a rule, as on the printed page.
                        return group[0]!.role === "credit" || group[0]!.role === "reading"
                            ? <div key={groupIndex} className={styles.billCredits}>{lines}</div>
                            : <Fragment key={groupIndex}>{lines}</Fragment>;
                    })}
                </header>
            )}
            {titleLength > 1 && (
                <div className={styles.viewerLetterhead}>
                    {title.slice(0, titleLength).map((block, index) => (
                        <div key={index} id={block.sectionId} className={block.sectionId ? styles.sectionAnchor : undefined}>
                            {renderRuns(block.runs, false)}
                        </div>
                    ))}
                </div>
            )}
            {renderBlocks(titleLength > 1 ? blocks.slice(titleLength) : blocks)}

        </article>
    );
}

/** Title-page lines, with each run of credit and reading lines kept together. */
function titlePageGroups(lines: BillTitleLine[]): BillTitleLine[][] {
    const groups: BillTitleLine[][] = [];
    const isCredit = (line: BillTitleLine) => line.role === "credit" || line.role === "reading";
    for (const line of lines) {
        const last = groups.at(-1);
        if (last && isCredit(line) && isCredit(last[0]!)) last.push(line);
        else groups.push([line]);
    }
    return groups;
}

function renderBlocks(blocks: Block[]): ReactNode {
    const result: ReactNode[] = [];
    for (let index = 0; index < blocks.length; index += 1) {
        const block = blocks[index];
        const heading = (block.kind === "paragraph" || block.kind === "heading")
            ? /^\s*Signatures? of (?:Enactment|Ceremony):?\s*(?:\n|$)/i.exec(runsText(block.runs)) : null;
        if (!heading || !(block.kind === "paragraph" || block.kind === "heading")) {
            result.push(<BlockView key={index} block={block} />);
            // "...be transmitted to:" followed by one official per paragraph.
            if (block.kind === "paragraph" && !block.clause && TRANSMITTAL.test(runsText(block.runs))) {
                const recipients = transmittalRecipients(blocks, index + 1);
                if (recipients.items.length) {
                    result.push(
                        <ul key={`${index}-recipients`} className={styles.recipientList}>
                            {recipients.items.map((item, itemIndex) => (
                                <li key={itemIndex} id={item.sectionId} className={item.sectionId ? styles.sectionAnchor : undefined}>
                                    {renderRuns(item.runs)}
                                </li>
                            ))}
                        </ul>,
                    );
                    index = recipients.end - 1;
                }
            }
            continue;
        }
        const [label, remainder] = splitTypedMarker(block.runs, heading[0].length);
        const following = blocks[index + 1];
        if (!runsText(remainder).trim() && following &&
            (following.kind === "paragraph" || following.kind === "heading") &&
            runsText(following.runs).trimStart().startsWith(heading[0].trim())) {
            result.push(<span key={index} id={block.sectionId} className={styles.sectionAnchor} />);
            continue;
        }
        const cards: { runs: InlineRun[]; sectionId?: string }[] = [];
        if (runsText(remainder).trim()) cards.push({ runs: remainder });
        while (index + 1 < blocks.length) {
            const next = blocks[index + 1];
            const pendingSignature = cards.length > 0 && /(?:^|\n)\s*_{3,}\s*$/.test(runsText(cards[cards.length - 1].runs));
            if (next.kind !== "paragraph" || (!/^\s*_{3,}/.test(runsText(next.runs)) &&
                !(pendingSignature && runsText(next.runs).length < 300 && !/^\s*(?:SECTION|Signatures?)\b/i.test(runsText(next.runs))))) break;
            cards.push(next);
            index += 1;
        }
        // Templates that separate signers with horizontal rules instead.
        const ruled = ruledSignatureCards(blocks, index + 1);
        const groupKey = index;
        if (ruled.cards.length) index = ruled.end - 1;
        // A ruled card's offices are separate source paragraphs, so their breaks are kept.
        const signers = [...(cards.length ? signatureCards(cards) : []), ...ruled.cards.map(card => ({ ...card, stacked: true }))]
            .filter(card => runsText(card.runs).trim() || card.runs.some(run => run.navigationId));
        result.push(
            <section key={groupKey} className={styles.signatureGroup}>
                <h3 id={block.sectionId} className={styles.sectionAnchor}>{renderRuns(label, false)}</h3>
                <div className={styles.signatureGrid}>
                    {signers.map((card, cardIndex) => (
                        <div key={cardIndex} className={"stacked" in card ? `${styles.signatureCard} ${styles.signatureCardStacked}` : styles.signatureCard}>
                            <Signature runs={card.runs} />
                        </div>
                    ))}
                </div>
            </section>,
        );
    }
    return result;
}

function Signature({ runs }: { runs: InlineRun[] }) {
    const { rule, name, separator, position } = signatureIdentity(runs);
    return <>
        {rule.length > 0 && <span className={styles.signatureLine}>{renderRuns(rule, false)}</span>}
        <span className={styles.signatureName}>{renderRuns(name, false)}</span>
        <span className={styles.signatureSeparator}>{renderRuns(separator, false)}</span>
        {position.length > 0 && <span className={styles.signaturePosition}>{renderRuns(position, false)}</span>}
    </>;
}

function BlockView({ block }: { block: Block }) {
    switch (block.kind) {
        case "heading": {
            const text = runsText(block.runs);
            // Docs exports the blank lines an author styled as headings, and
            // `# **` is all that is left of one with only emphasis in it.
            if (!/[\p{L}\p{N}]/u.test(text)) return null;
            // A whole paragraph set in a heading style -- the adjournment
            // notice under every agenda -- would otherwise print at title size.
            if (text.length > 160) {
                return (
                    <p
                        id={block.sectionId}
                        className={anchorClass(styles.viewerParagraph, block.sectionId)}
                    >
                        {renderRuns(block.runs)}
                    </p>
                );
            }
            return (
                <Heading level={block.level} sectionId={block.sectionId}>
                    {renderRuns(block.runs)}
                </Heading>
            );
        }

        case "paragraph": {
            if (block.clause) {
                const [marker, text] = splitTypedMarker(block.runs, block.clause.markerLength);
                return (
                    <p id={block.sectionId} className={anchorClass(styles.viewerClause, block.sectionId)}
                        style={{ "--clause-depth": Math.min(block.clause.depth, 4), "--clause-marker-width": `${block.clause.markerLength + 1}ch` } as CSSProperties}>
                        <span className={styles.clauseMarker}>{renderRuns(marker, false)}</span>
                        <span>{renderRuns(text)}</span>
                    </p>
                );
            }
            // pre-wrap keeps the line breaks the author typed. The export does
            // not soft-wrap, but text pasted from a PDF carries the PDF's
            // wraps, which renderRuns turns back into spaces. A bill's letterhead is those breaks and nothing else: five short
            // bold lines. Centering them, at the line's own spacing, is the
            // title; the extra gap a body paragraph gives a typed break would
            // string it down the page.
            const letterhead = isLetterhead(block.runs);
            return (
                <p
                    id={block.sectionId}
                    className={anchorClass(
                        letterhead ? styles.viewerLetterhead : styles.viewerParagraph,
                        block.sectionId,
                    )}
                >
                    {renderRuns(block.runs, !letterhead)}
                </p>
            );
        }

        case "quote":
            return (
                <blockquote>
                    {renderBlocks(block.blocks)}
                </blockquote>
            );

        case "list":
            if (block.agenda) return <Agenda block={block} />;
            return block.ordered ? (
                // Numbering comes from the document itself, so a list that
                // resumes at 7 is shown starting at 7.
                <ol
                    start={block.start}
                    className={block.numbering ? styles.listTyped : undefined}
                >
                    {block.items.map((item, index) => {
                        const [label, text] = splitTypedMarker(item.runs, item.typedMarker ?? 0);
                        return (
                            <li
                                key={index}
                                value={item.value}
                                id={item.sectionId}
                                className={item.sectionId ? styles.sectionAnchor : undefined}
                            >
                                {label.length > 0 && (
                                    <span className={styles.typedMarker}>{renderRuns(label)}</span>
                                )}
                                {renderRuns(text)}
                                {renderBlocks(item.blocks)}
                            </li>
                        );
                    })}
                </ol>
            ) : (
                <ul>
                    {block.items.map((item, index) => (
                        <li
                            key={index}
                            id={item.sectionId}
                            className={[item.sectionId ? styles.sectionAnchor : "", item.checked !== undefined ? styles.taskItem : ""].filter(Boolean).join(" ") || undefined}
                        >
                            {item.checked !== undefined && <span className={styles.taskMarker} role="img" aria-label={item.checked ? "Completed" : "Not completed"}>{item.checked ? "☑" : "☐"}</span>}
                            {renderRuns(item.runs)}
                            {renderBlocks(item.blocks)}
                        </li>
                    ))}
                </ul>
            );

        case "table": {
            const presented = presentTable(block);
            const prose = presented.rows.some((row) =>
                row.cells.filter((cell) => runsText(cell).trim().length >= 80).length >= 2,
            );
            return (
                <div className={styles.viewerTable} tabIndex={0} role="region" aria-label="Document table">
                    <table className={prose ? styles.proseTable : undefined}>
                        {presented.caption && (
                            <caption>{renderRuns(presented.caption)}</caption>
                        )}
                        {presented.header && (
                            <thead>
                                <Row row={presented.header} cell="th" />
                            </thead>
                        )}
                        <tbody>
                            {presented.rows.map((row, index) => (
                                <Row key={index} row={row} cell="td" />
                            ))}
                        </tbody>
                    </table>
                </div>
            );
        }

        case "layout":
            return (
                <div className={styles.viewerLayout}>
                    {block.rows.map((row, index) => (
                        <LayoutRow key={index} row={row} />
                    ))}
                </div>
            );

        case "rule":
            return <hr />;
    }
}

/**
 * A row of a table the author used for layout, read as text instead.
 *
 * The first cell with anything in it is the item; the minutes template puts
 * who leads it, or who was present for it, in the cells after. Those are an
 * aside beside the text rather than a column, and an empty cell -- the
 * template leaves plenty -- is nothing at all.
 */
function LayoutRow({ row }: { row: TableRow }) {
    const filled = row.cells.filter((cell) => runsText(cell).trim().length > 0 || cell.some(run => run.image));
    if (filled.length === 0) return null;

    const [item, ...aside] = filled;

    return (
        <div className={styles.viewerLayoutRow}>
            <p className={styles.viewerLayoutItem}>{renderRuns(item, true, false)}</p>
            {aside.length > 0 && (
                <p className={styles.viewerLayoutAside}>
                    {aside.map((cell, index) => (
                        <span key={index}>{renderRuns(cell, true, false)}</span>
                    ))}
                </p>
            )}
        </div>
    );
}

/**
 * An agenda, laid out the way the Doc it came from is: each item a numbered
 * heading, and what falls under it indented beneath.
 *
 * The number is printed rather than left to the list marker so that it can be
 * set at the heading's size, and so it is the number the export wrote.
 */
function Agenda({ block }: { block: Extract<Block, { kind: "list" }> }) {
    return (
        <ol className={styles.agenda}>
            {block.items.map((item, index) => {
                const [title, ...rest] = item.blocks;
                const heading = title?.kind === "heading" && title.marker ? title : null;
                const body = heading ? rest : item.blocks;
                return (
                    <li key={index} value={item.value} className={styles.agendaItem}>
                        {heading && (
                            <h2
                                id={heading.sectionId}
                                className={[
                                    styles.agendaTitle,
                                    heading.ruled ? styles.agendaTitleRuled : "",
                                    heading.sectionId ? styles.sectionAnchor : "",
                                ].join(" ").trim()}
                            >
                                <span className={styles.agendaNumber}>{heading.marker}</span>{" "}
                                <span>{renderRuns(heading.runs)}</span>
                            </h2>
                        )}
                        {(item.runs.length > 0 || body.length > 0) && (
                            <div className={styles.agendaBody}>
                                {item.runs.length > 0 && (
                                    <p className={styles.viewerParagraph}>{renderRuns(item.runs)}</p>
                                )}
                                {renderBlocks(body)}
                            </div>
                        )}
                    </li>
                );
            })}
        </ol>
    );
}

function Heading({
    level,
    sectionId,
    children,
}: {
    level: number;
    sectionId?: string;
    children: ReactNode;
}) {
    // Levels are relative to the page's own h1, which is the document title.
    // `#` and `##` share an element, so the class is what sets them apart.
    const props = {
        id: sectionId,
        className:
            [level === 1 ? styles.viewerTopHeading : "", sectionId ? styles.sectionAnchor : ""]
                .join(" ")
                .trim() || undefined,
        children,
    };
    switch (level) {
        case 1:
        case 2:
            return <h2 {...props} />;
        case 3:
            return <h3 {...props} />;
        case 4:
            return <h4 {...props} />;
        default:
            return <h5 {...props} />;
    }
}

/** The outline scrolls to this block, so it clears the sticky header. */
function anchorClass(className: string, sectionId?: string): string {
    return sectionId ? `${className} ${styles.sectionAnchor}` : className;
}

function Row({ row, cell }: { row: TableRow; cell: "th" | "td" }) {
    const Cell = cell;
    return (
        <tr>
            {row.cells.map((runs, index) => (
                <Cell key={index} className={runsText(runs).trim().length >= 80 ? styles.viewerLongCell : undefined}>
                    {renderRuns(runs, true, false)}
                </Cell>
            ))}
        </tr>
    );
}

/**
 * The "a." an author typed, apart from the words after it, so it can hang in
 * the margin like any other list marker.
 *
 * Runs are split rather than dropped: a citation can begin on the letter, and
 * the run that carries its anchor must survive even if it is only the space.
 */
function splitTypedMarker(runs: InlineRun[], length: number): [InlineRun[], InlineRun[]] {
    if (length === 0) return [[], runs];
    const label: InlineRun[] = [];
    const text: InlineRun[] = [];
    let remaining = length;
    for (const run of runs) {
        if (remaining <= 0) {
            text.push(run);
        } else if (run.text.length <= remaining) {
            label.push(run);
            remaining -= run.text.length;
        } else {
            label.push({ ...run, text: run.text.slice(0, remaining) });
            text.push({ ...run, text: run.text.slice(remaining), anchor: false });
            remaining = 0;
        }
    }
    // pre-wrap would print the space that separated the letter from the words.
    while (text.length > 0 && /^[ \t]/.test(text[0]!.text)) {
        const trimmed = { ...text[0]!, text: text[0]!.text.replace(/^[ \t]+/, "") };
        if (trimmed.text || trimmed.anchor) {
            text[0] = trimmed;
            break;
        }
        text.shift();
    }
    return [label, text];
}

/**
 * `gaps` sets a typed break a little apart from the line above it; `reflow`
 * first turns a pasted PDF's line wraps back into spaces (lib/hard-wraps).
 * Reflowing here, as the text is drawn, leaves the parsed blocks -- which the
 * bill header, signatures and outline read line by line -- as they were. A
 * table cell's lines are its author's, so cells keep every break.
 */
function renderRuns(runs: InlineRun[], gaps = true, reflow = gaps): ReactNode {
    if (reflow) runs = reflowRuns(runs);
    return runs.map((run, index) => <Run key={index} run={run} gaps={gaps} />);
}

/** Pixels. The reading column is at most 880 wide, so an inline image this wide goes on its own line. */
const WIDE_INLINE_IMAGE = 700;

function Run({ run, gaps }: { run: InlineRun; gaps: boolean }) {
    if (run.image?.marker) return <span className={run.image.inline ? styles.imageMarker : styles.imageMarkerLine}>{run.image.alt}</span>;
    if (run.image) return (
        // Version-bound images retain their dimensions and scale to the reading pane.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={run.image.src} width={run.image.width} height={run.image.height} alt={run.image.alt}
            className={!run.image.inline ? styles.documentImage : run.image.width >= WIDE_INLINE_IMAGE ? styles.documentWideInlineImage : styles.documentInlineImage} loading="lazy" />
    );
    if (run.navigationId) return <span id={run.navigationId} className={styles.sectionAnchor} />;
    let node: ReactNode = gaps ? withLineGaps(run.text) : run.text;

    if (run.smallCaps) node = <span className={styles.smallCaps}>{node}</span>;
    if (run.superscript) node = <sup className={styles.superscript}>{node}</sup>;
    if (run.strike) node = <s>{node}</s>;
    if (run.italic) node = <em>{node}</em>;
    if (run.bold) node = <strong>{node}</strong>;

    if (run.href) {
        node = (
            <a
                href={run.href}
                target="_blank"
                rel="noreferrer"
            >
                {node}
            </a>
        );
    }

    if (run.annotationId) {
        node = (
            <mark
                // Only the first run of a citation carries the anchor, so a
                // highlight broken up by a bold word has one target, not three.
                id={run.anchor ? `annotation-${run.annotationId}` : undefined}
                // scroll-mt clears the sticky header.
                className={styles.annotation}
            >
                {node}
            </mark>
        );
    }

    return node;
}

/**
 * A newline the author typed, set a little apart from the line above it.
 *
 * Under pre-wrap a typed break and a wrapped line sit the same distance
 * apart, so a list of short lines in a cell reads as one ragged paragraph.
 * The spacer is a block of its own, which breaks the line without the
 * newline character, and stays inside any highlight or bold around it.
 */
/**
 * The enacting heading a bill sets in short bold lines, one under the next.
 *
 * "Senate / of the / Student Government Association / of / The Johns Hopkins
 * University" is one paragraph only because the export put a break where the
 * Doc centered a line. It is not a list of sentences.
 */
function isLetterhead(runs: InlineRun[]): boolean {
    const lines = runsText(runs)
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
    if (lines.length < 3 || lines.length > 6) return false;
    if (lines.some((line) => line.length > 42 || /[.:]/.test(line))) return false;

    for (const run of runs) {
        if (!run.bold && /[^\s]/.test(run.text)) return false;
    }
    return true;
}

/**
 * Docs exports a merged banner cell as a header row with the other cells
 * empty. That banner is the table's caption, and the short row under it --
 * "Current language", "Proposed language" -- is the header the delimiter
 * could not see, because the export always marks the first row as one.
 */
function presentTable(block: Extract<Block, { kind: "table" }>): {
    caption: InlineRun[] | null;
    header: TableRow | null;
    rows: TableRow[];
} {
    let header = block.header;
    let rows = block.rows;
    let caption: InlineRun[] | null = null;

    if (header) {
        const filled = header.cells.filter((cell) => runsText(cell).trim().length > 0 || cell.some(run => run.image));
        if (filled.length === 1 && header.cells.length > 1) {
            caption = filled[0]!;
            header = null;
        }
    }

    const labels = rows[0];
    if (
        caption &&
        labels &&
        rows.length > 1 &&
        labels.cells.filter((cell) => runsText(cell).trim().length > 0).length >= 2 &&
        labels.cells.every((cell) => runsText(cell).trim().length <= 48)
    ) {
        header = labels;
        rows = rows.slice(1);
    }

    return { caption, header, rows };
}

function withLineGaps(text: string): ReactNode {
    if (!text.includes("\n")) return text;
    return text.split("\n").flatMap((piece, index) =>
        index === 0 ? [piece] : [<span key={index} className={styles.lineGap} aria-hidden="true" />, piece],
    );
}
