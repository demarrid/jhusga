/**
 * Early PDF imports contain one newline per printed line and no indentation.
 * Recover paragraph boundaries from the meeting and opinion templates. Offsets
 * always address the stored text, even when a heading wraps onto a second line.
 */
export type PdfPart = {
    start: number;
    end: number;
    level?: 2 | 3;
    title?: string;
    clause?: { depth: number; markerLength: number };
};

const business = /^(?:\d+\. )?(?:Call to Order|Convening Business|Amendment and Approval|Public Input|Reports|Non-Legislative Business|First Reading|Second Reading|Prospective Legislation|Adjournment)\b/i;
const caption = /^(?:JUDICIARY OF THE |No\.\s*\d|[A-Z].+, PETITIONER v\. |(?:ON WRIT OF )?CERTIORARI TO THE |\[.*\]$|CHIEF JUSTICE |\*Note |.+, J\., delivered the opinion )/;
const opinionParagraph = /^(?:Petitioner alleges |Petitioner .+ filed a petition |Following this process, |After a rigorous review |Oral arguments occurred )/;

export function pdfReading(content: string): PdfPart[] | null {
    const senate = /^\d+(?:st|nd|rd|th) .+Student Government Association\nSenate Meeting #\d+\n[^\n]+\nAGENDA\n/.test(content)
        && /\nMINUTES\n\d+\. Call to Order/.test(content);
    const opinion = content.startsWith("JUDICIARY OF THE ") && content.includes("\nSyllabus\n")
        && content.includes("\nOpinion of the Court\n") && /\nI\n[\s\S]+\nII\n/.test(content);
    if ((!senate && !opinion) || /\n\n|^\s+|^#{1,6} /m.test(content.trimEnd())) return null;

    const banner = content.slice(0, content.indexOf("\n"));
    const end = content.trimEnd().length;
    const parts: PdfPart[] = [];
    const begin = (start: number, options: Omit<PdfPart, "start" | "end"> = {}) => {
        const previous = parts.at(-1);
        if (previous) previous.end = start - 1;
        parts.push({ start, end, ...options });
    };
    const heading = (at: number, title: string, level: 2 | 3) => begin(at, { level, title });
    let previous = "";
    for (const match of content.matchAll(/^.+$/gm)) {
        const line = match[0];
        const at = match.index;
        // A topic and its opening words can share the same printed line.
        if (at < (parts.at(-1)?.start ?? 0)) continue;
        if (senate) {
            const item = /^([a-z]|[ivx]+|\d+)\. /.exec(line);
            if (/^(AGENDA|MINUTES)$/.test(line)) {
                heading(at, line, 2);
            } else if (business.test(line)) {
                heading(at, line, 3);
            } else if (item) {
                // A numbered schedule below a roman point is not another
                // agenda heading. Preserve the printed numbers, including restarts.
                const depth = /^\d/.test(item[1]) ? 2 : /^[ivx]+$/.test(item[1]) ? 1 : 0;
                begin(at, { clause: { depth, markerLength: item[1].length + 1 } });
            } else if (!at || line === banner ||
                /^Senate Meeting #|^Time-length and adjournment estimates/.test(line) ||
                /^Senate Meeting #/.test(previous) || parts.at(-1)?.level) {
                begin(at);
            }
        } else {
            if (/^(Syllabus|Opinion of the Court)$/.test(line)) {
                heading(at, line, 2);
            } else if (/^[IVX]+$/.test(line)) {
                // The topic following a numeral is printed in bold, with a colon.
                // A long topic may span two lines before the opinion resumes.
                const topic = /^([A-Z][\p{L} \n&-]{2,95}): /u.exec(content.slice(at + line.length + 1));
                const title = topic ? line + " " + topic[1].replace(/\n/g, " ") : line;
                heading(at, title, 3);
                if (topic) begin(at + line.length + 1 + topic[0].length);
            } else if (!at || caption.test(line) || opinionParagraph.test(line) || parts.at(-1)?.level) {
                begin(at);
            }
        }
        previous = line;
    }
    return parts;
}
