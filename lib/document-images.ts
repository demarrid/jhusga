/** Image metadata passed to the viewer; image bytes stay on the server. */
export type DocumentImage = {
    offset: number;
    inline?: boolean;
    src: string;
    alt: string;
    width: number;
    height: number;
    /** A copy of the site's own seal (lib/seal.ts), so a bill header can draw public/archive/sga-seal.png instead. */
    seal?: boolean;
    /** Only a note that the source has a picture here (lib/pdf-image-markers.ts): the page prints `alt` and there is no `src`. */
    marker?: boolean;
};
