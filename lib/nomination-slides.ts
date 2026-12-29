/**
 * The archive flattened the last slide of this deck across four columns,
 * including the spaces between individual letters. These are the line breaks
 * and word boundaries from page 3, read across each row. Only use the layout
 * when every non-space character matches. Render from the original offsets.
 */
const rows = [
    ["PUBLIC HEALTH", "MOLECULAR &", "CHEMISTRY", "SOCIOLOGY /"],
    ["STUDIES", "CELLULAR BIOLOGY", "", "INTERNATIONAL"],
    ["", "/ PUBLIC HEALTH", "ACADEMIC AFFAIRS", "STUDIES"],
    ["KSAS SHARED", "STUDIES", "VICE CHAIR", "MINOR IN HISTORY"],
    ["GOVERNANCE SGA", "", "", ""],
    ["REPRESENTATIVE", "ACADEMIC AFFAIRS", "", "CRITICAL DIASPORA"],
    ["", "CHAIR", "", "INITIATIVE MEMBER"],
];
type Range = { start: number; end: number };

export function nominationSlides(content: string) {
    if (!content.startsWith("# KSAS CURRICULUM COMMITTEE NOMINATIONS\n")) return null;
    const committee = content.indexOf("## KSAS — CURRICULUM — COMMITTEE\n");
    const split = /^(Students are nominated for by the)\n\n##( SGA\.)\n\nPitch Deck +2\n\n/m.exec(content);
    const roster = /^## NOMINEES — (.+)\n\n(.+)\n\n(?=## Sources\n)/m.exec(content);
    if (committee < 0 || !split || !roster || split.index + split[0].length !== roster.index) return null;

    const names = [...roster[1].matchAll(/\S+(?: \S+)*/g)];
    if (names.map(name => name[0]).join("|") !== "KOBI KHONG|NASREEN NAQCI|SHALALA LENY|VANESSA HAN") return null;
    const first = roster.index + "## NOMINEES — ".length;
    const nominees = names.map(name => ({
        name: { start: first + name.index, end: first + name.index + name[0].length },
        paragraphs: [] as Range[][],
    }));

    let cursor = first + roster[1].length + 2;
    const end = cursor + roster[2].length;
    // Each column starts a new paragraph at different rows on the slide.
    const starts = [[0, 3], [0, 5], [0, 2], [0, 3, 5]];
    for (const [line, cells] of rows.entries()) {
        for (const [column, cell] of cells.entries()) {
            if (!cell) continue;
            const { paragraphs } = nominees[column];
            if (starts[column].includes(line)) paragraphs.push([]);
            const ranges = paragraphs.at(-1)!;
            for (const word of cell.split(" ")) {
                // Keep one source space between words, including wrapped lines.
                if (ranges.length) {
                    if (content[cursor] !== " ") return null;
                    ranges.push({ start: cursor, end: cursor + 1 });
                }
                for (const letter of word) {
                    while (content[cursor] === " ") cursor++;
                    if (content[cursor] !== letter) return null;
                    ranges.push({ start: cursor, end: ++cursor });
                }
            }
        }
    }
    if (cursor !== end) return null;
    const headings = [
        { start: committee, title: "KSAS CURRICULUM COMMITTEE" },
        { start: roster.index, title: "NOMINEES" },
        { start: end + 2, title: "Sources" },
    ];
    // The extractor mistook the final word of the sentence for a heading.
    const lastWord = split.index + split[0].indexOf(split[2]);
    const sentence = [
        { start: split.index, end: split.index + split[1].length },
        { start: lastWord, end: lastWord + split[2].length },
    ];
    return { headings, nominees, sentence };
}
