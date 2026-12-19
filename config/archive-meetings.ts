// Reviewed against the meeting headings and matching business in the other
// half of each pair. See docs/local-archive-import.md for date conflicts.
type ArchiveMeeting = {
    datedOn: string;
    role: "agenda" | "minutes";
    body: "senate" | "executive";
    displayTitle: string;
};

const records: [string, string, ArchiveMeeting["role"], ArchiveMeeting["body"], string?][] = [
    ["1WUIjp3OMHbuV5bc86cVfJshGv4dvGkZR", "2010-09-21", "minutes", "senate"],
    ["1MMxuT9q0kaiDsn5BHx8iiRWLLk3SFoO7", "2010-11-09", "minutes", "senate"],
    ["1-O8ZhjhZZ6yGKqQct-YvtWQ_1WcBlZJ7", "2011-02-01", "minutes", "senate"],
    ["128cR8-otpykw2JPficbT91KLre1GcD4c", "2011-02-08", "minutes", "senate"],
    ["1fbrkE90UAn6P3DJqHC2IcJJEvuuMKxEt", "2011-02-15", "minutes", "senate"],
    ["1ye0FRZPJ3_rIERzBsaxn2FZUIakBup4R", "2011-02-22", "minutes", "senate"],
    ["1vNDO6TiTeG0hZtOYm8myLAhw7f5b2VmH", "2011-03-01", "minutes", "senate"],
    ["1ygLgszC6kMR1dF4Xr9GXnhYTRiyy5Bi4", "2011-03-08", "minutes", "senate"],
    ["18-QMp1isBOQyXc0kG0231vknXrHqcvSK", "2011-03-15", "minutes", "senate"],
    ["12bKyCqbiUm1XaExJv8Pl_H93dyLDtG_k", "2011-03-29", "minutes", "senate"],
    ["17qLwVA4iLBMXev1O0sjN4OLy2XkgTLKy", "2011-04-12", "minutes", "senate"],
    ["1ZDArtaIVCLCvAvrMKSykJwlJusBkI9Ac", "2011-04-19", "minutes", "senate"],
    ["1GJONIDH3kxZczZ5hq-iFytDBZI_CskYo", "2011-04-26", "minutes", "senate"],
    ["1edSZ7gbhfzwgJoosp-QrC8cqf6x8ilXk", "2011-05-03", "minutes", "senate"],
    ["1eMPEZ8ltO3-t3WgN8Bfnsb9LmQfsK3Vw", "2012-02-01", "minutes", "executive"],
    ["1IB1ikgsNp2iRa7yr8UQ_UEorgTVPAHzW", "2012-03-14", "agenda", "executive", "(draft with President Daniels)"],
    ["1e276abWsMIDJdi_yNoqKLqxIvzCTLkpe", "2011-08-30", "agenda", "senate"],
    ["1c0InqICG7tQAnmmlKhM0X32ORX5AmgRa", "2011-08-30", "minutes", "senate"],
    ["1F6HFxmLGVFcCi9hzDa_s5-RukK2ewr4u", "2011-09-06", "agenda", "senate"],
    ["1D96LU38NOrIkX7IF-LKR3dBqM4xz0kSD", "2011-09-06", "minutes", "senate"],
    ["15vPzuRTzqOrTtAQWm41Af3CfiEXrPH9l", "2011-09-06", "minutes", "senate", "(second copy)"],
    ["1SJi0f7KoZw6o1J4cNON4EuHEr_d82prj", "2011-09-13", "agenda", "senate"],
    ["1pz-d_18Gfa_GRoVfVlJ8J9oaCYyiCWz-", "2011-09-13", "agenda", "senate", "(updated)"],
    ["15ee3A5VTOufoWWNsRQbPXS4rhX_tXm2v", "2011-09-13", "minutes", "senate"],
    ["18wlY3w0Y3lNdpscY-30u1B-ruuo-HPqT", "2011-09-20", "agenda", "senate"],
    ["1DJF7mHxJUDmjCzuzrccZW1QfdVEN7j5N", "2011-09-20", "minutes", "senate"],
    ["1Uc3uZw2MN23GkTOx-U5thNYj_JOVWZr6", "2011-09-27", "minutes", "senate", "(corrected)"],
    ["18i_EhO5ZC6KfGl9SEc_xWjPGMBYlyB58", "2011-10-04", "agenda", "senate"],
    ["18AIc7_Z_vLSd1XsX-wC8sp-T0aayEAax", "2011-10-04", "minutes", "senate"],
    ["1n60vJflXc3iMcOoo_Oz9dUihY_pK4lfB", "2011-10-11", "agenda", "senate", "(with President Daniels)"],
    ["1FzyJmRUF5lx9TVElwkFLanCZ9zY9yfQj", "2011-10-11", "minutes", "senate"],
    ["1xaTdrm0bMfvyIT8AiRehz-qYUH90d814", "2011-10-18", "agenda", "senate"],
    ["1M83B8S2pY661T-b9fHMHh3rfOI_JtZxi", "2011-10-18", "minutes", "senate"],
    ["1DZUhShcq8Ob0x8RcJ8Z0mouipkCBP4fC", "2011-10-25", "agenda", "senate"],
    ["1eUIzPqsbenvA02MEioh_JBGGHz8B2KVU", "2011-10-25", "minutes", "senate"],
    ["1WJauQHROxUIkAWMJ8_7EXiVCowwg3UEX", "2011-11-01", "minutes", "senate"],
    ["1pOGihEb3BbGQ-j2MBX_TNb_QJaTN_HLm", "2011-11-08", "agenda", "senate"],
    ["1JP3HadMKMdpKDNBSY0-wSqGPzPV4y7BV", "2011-11-08", "minutes", "senate"],
    ["10EbeVqZW5JeXi_jrZ374mcM8-ze48l_V", "2011-11-15", "agenda", "senate"],
    ["1oiKFLIU9oLDax9TtFXmQSYthsdxc8cq0", "2011-11-15", "minutes", "senate"],
    ["1lUXegxvHOyC6SVUddhSklLFePCXZZdJk", "2012-01-31", "agenda", "senate"],
    ["1sJEqadORaiU1EviGaWcppGEnhsvtSV8T", "2012-01-31", "minutes", "senate"],
    ["1OFeHaSzl4c62lDnmui1Ak1HBxotMutfr", "2012-02-07", "minutes", "senate"],
    ["1JQOQtiAd1iSQCrwmN-uqM96dntB8n9y7", "2012-02-21", "agenda", "senate"],
    ["1BQM0VISvKF-b6ublva76Sei0wQSlptgO", "2012-02-21", "minutes", "senate"],
    ["1ejYOpKC-ofKa3Y0y7B9xO6OKxksX567Z", "2012-02-28", "agenda", "senate"],
    ["1D8Wl6yjhvZ_h9GE9YPrV5Ud47yEQ366I", "2012-02-28", "minutes", "senate"],
    ["1KkxFTuqxE080nNLC1ww8nEG2cyu43GBm", "2012-03-06", "agenda", "senate"],
    ["1_BLJMcazhK0FnaLxiOz2yzSEAQJ_IIZf", "2012-03-06", "minutes", "senate"],
    ["1V9ghrDCkh2yr_hVrDhU3cjTFeeX5BNv8", "2012-03-13", "agenda", "senate"],
    ["1QuxOdVlX7aaHQ4FNN657qaMe4MJIlHlf", "2012-03-13", "minutes", "senate"],
    ["1qP-qNh8pxxvwXevykY-C3-mSFpgNKhce", "2012-03-27", "agenda", "senate"],
    ["1FWAGJLNrxNi8v2cKA9HwIJHMdaYWjqgT", "2012-04-03", "agenda", "senate"],
    ["1uuG9J578RjltEJ94MJVSPgxN8yOyJ3rY", "2012-04-03", "minutes", "senate"],
    ["1zmP0xmX1d_i6SygdURW4q4iy-L_A13p9", "2012-04-10", "agenda", "senate"],
    ["1f9OOhM9ixP8_-909kSJvdjEVQ-XYdbaX", "2012-04-10", "minutes", "senate"],
    ["1womp_7d3DL3t7SQyFg9ovXZ-lkBhjEbq", "2012-04-17", "agenda", "senate"],
    ["19poiW78yNQTVS8Ilido4EPBhKJPnwgcf", "2012-04-17", "minutes", "senate"],
    ["16nXtS6g-bnrNSIXwoD84H4xYJ4MhrLFQ", "2012-04-17", "minutes", "senate", "(second copy)"],
    ["1MqJyytknKw7XNV4FW-9YmuNsyVZAoOVX", "2012-04-24", "agenda", "senate"],
    ["1LDobZtPDCZbdIXFAscDr7jWD3VlFbKhF", "2012-04-24", "minutes", "senate"],
    ["1rJZYwm0TOUwGf5MxLOUMHKLvVlIh8zyk", "2012-05-01", "agenda", "senate"],
];

export const archiveMeetings: Record<string, ArchiveMeeting> = Object.fromEntries(
    records.map(([id, datedOn, role, body, note]) => {
        const label = new Date(datedOn + "T12:00:00Z").toLocaleDateString("en-US", {
            month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
        });
        const group = body === "senate" ? "Senate" : "Executive Board";
        const purpose = role === "agenda" ? "Agenda" : "Minutes";
        const displayTitle = `${group} Meeting — ${purpose} (${label})` + (note ? " " + note : "");
        return [id, { datedOn, role, body, displayTitle }];
    }),
);
