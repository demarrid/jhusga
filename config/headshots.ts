/**
 * Contact-page headshots.
 *
 * The sync reads this folder on every run (see lib/headshots.ts). Each image
 * is named for its owner's email address, the part before the @:
 * "ddosunm1.jpg" is the headshot for ddosunm1@jh.edu. To add, replace or
 * remove a photo, change the folder; the next sync picks it up.
 *
 *   drive.google.com/drive/folders/<HEADSHOTS_FOLDER_ID>
 *
 * Overridable by env so a deploy can be repointed without a code change.
 */
export const HEADSHOTS_FOLDER_ID =
    process.env.SGA_HEADSHOTS_FOLDER_ID || "1dd0HMxjUQY4rJlv8dBe2_yduZcdEyVtA";

/** Stored square edge in pixels: twice the largest size the page draws. */
export const HEADSHOT_SIZE = 192;
