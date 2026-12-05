import type { DocumentDuplicate } from "@/lib/duplicates";

/**
 * Reviewed copies of the same document, by Drive file ID.
 *
 * `npm run duplicates` proposes groups and writes them for review; add a group
 * here only once the texts have been read side by side. Applied by sync
 * (`recordDuplicates` in lib/sync.ts) or at once with `npm run duplicates --
 * --apply`. Removing a group shows its copies again on the next run.
 */
export const DOCUMENT_DUPLICATES: readonly DocumentDuplicate[] = [
    {
        title: "SGA-R-1718.01 - Ban the Box Resolution",
        // Word original in JHU SGA (2017-2018)/Legislation/Passed Legislation.
        keep: "1qx7veDW2RyZqRjDBCqAvbKUGbvWd9xXW",
        // PDF export in .../Legislation for Archives/Passed Legislation.
        copies: ["1rmdE25rOWZDLcjoVp86EFc9-21oMrm79"],
    },
    // Reviewed from `npm run duplicates` on 2026-12-04: every proposed group
    // except Senate Meeting #23 and #24 (112th; the kept Google Doc is filed
    // under Agenda Items and may have been edited after the Minutes PDF) and
    // Attendance Records (2019-2020) (the live linked sheet differs from the
    // archived one), which are held back for a closer read.
    {
        title: "01. Dragon Boat Club, Johns Hopkins",
        keep: "18c1Y4t9_kgs5DuPgBEySJ7S2_BjXRSk1",
        copies: ["1JgzYHz661OPj51lgxG5wpKFMPhcrxe9Z"],
    },
    {
        title: "02. Grilling Society, The Johns Hopkins University",
        keep: "1PkkEbLAO_7GcUjdrJk4ez5S-qlqVtE0L",
        copies: ["1tEhlLM6R_4YegpuVlwE8s9N3iOSZUZpD"],
    },
    {
        title: "03. Chinese Student Innovation and Entrepreneurship Association",
        keep: "1_hEIzqb4D0m7AjLjJUmcKaSNOQR4Yhqq",
        copies: ["17EVLQZdDnJwaFzV4X1pm9Gex5ZlYAMvL"],
    },
    {
        title: "04. HSI Outreach Program",
        keep: "16TBiE81crp8hPyZAXpSLW7L7Jsf21k3L",
        copies: ["18cA78VYJE4BK-WVEoVFSiCNTFgzJ3No0"],
    },
    {
        title: "05. JHU Step",
        keep: "17aH354hflctPbNo0UKS3Dbuon9MQqgyr",
        copies: ["1kOLC4AV8qUe14-m-hU1GQmmAHJyg73nX"],
    },
    {
        title: "06. Puerto Rican Society",
        keep: "1sLu6UBr_hxjRxFDIY0QB2DGRMjxy4NjN",
        copies: ["1uPpjBA6nKFTJq8GTS184tho1Q-zHd4te"],
    },
    {
        title: "07. Basketball, Men s Club",
        keep: "12tfkMsBgfrs0CeP848fy4y24BxoFrt7J",
        copies: ["1575-cM-vCcvaDpRRib0449ob6c-SXvGw"],
    },
    {
        title: "08. Hopkins Medical Device Network",
        keep: "1-A_u0X_Q_qxCySewsMlZndCySBdjK7M2",
        copies: ["1vFqPSgA442Cautmrh5ZbuN8qnKRC4Qnl"],
    },
    {
        title: "09. Airborne Blue Jays (JHU Skydiving Club)",
        keep: "11xrTSeWtqZicrOUoiulyo8a_1tK5vC-t",
        copies: ["1mc1t_XtzaOPifs-8flhuzda1p_U25nlH"],
    },
    {
        title: "10. Cuban American Undergraduate Students Association",
        keep: "12LNsKtGv1OeugLsSqw0eb9C6pbakESfU",
        copies: ["1WYtXHT_7L7eucwojzhwo53QGO3l-f8-V"],
    },
    {
        title: "11. Healing Hands",
        keep: "1pM7dzWwpNQOpF-z-SiolpC9KDZbQQ1nU",
        copies: ["1RBc6cJT8PZB55NhJDsXFkVmWvbyKBbxt"],
    },
    {
        title: "12. Unmanned Aerial Vehicle Club",
        keep: "1jB8enXBQ0UERbAxOpivnyzp7c8EWtX2h",
        copies: ["1TLVF5UIUlGPk_cflwI1gzyIGVszGYBq2"],
    },
    {
        title: "13. Johns Hopkins Affiliate of The Odyssey",
        keep: "1IWgiSp0tMKug31UfgL1SrebJseAkZk3P",
        copies: ["1VqkQkFbtL4YonCmy-5Q-m38UukBqPQyz"],
    },
    {
        title: "14. Hopkins Fire and Rescue Association",
        keep: "1-_ofxBoEsUNRMcWSgl_t-JC7xxv7m7-R",
        copies: ["12WbsS_0-u8IiQQ4GvvIZqchcwA7VF5_X"],
    },
    {
        title: "15. Charitable Arts",
        keep: "1IdMXrjhpv7ZgyEO8bWZFO_aPuz0dmqEQ",
        copies: ["1qgBfgcYhXo86WT7JGTCHsxiB9D2sDMCI"],
    },
    {
        title: "16. FEARless at Johns Hopkins University",
        keep: "1ttPaiXk0UFt3N7c7UULAPRvEbnWCIE1-",
        copies: ["1xdy9XqXwc26sEQ0FtKk2nMp9WbZ_aSDP"],
    },
    {
        title: "17. Hopkins Students for a Democratic Society",
        keep: "1iU1Vz-mW4eBThK8VkzrnFxLlcIS44gOG",
        copies: ["1zFTjXzK8qGSO44axe8pjCTOAx-v9sqyl"],
    },
    {
        title: "18. String Theory Yarn Club",
        keep: "1BAXnG8eBxcljn6ieedJD5X2sMWlfyq4A",
        copies: ["1MPek5lQ0llcExE_tI8xSIQaxGNBgxmXj"],
    },
    {
        title: "19 Latinos Unidos",
        keep: "1gLt0dpmCakZ8r5tX5gu_bN-a306GezH-",
        copies: ["1iElk-HnfjJKJSe1R0ubIG0rW1aINlnRH"],
    },
    {
        title: "20. JHU Magic- The Gathering",
        keep: "18p9iABahrW2CZn7XQ9CV-HCv9Ty_5Cls",
        copies: ["1Kh82Nwg0iEej4g9n-mstFz4G2pdoyYmG"],
    },
    {
        title: "21. Hopkins Association for Conservation Biology",
        keep: "1dIaKbcLlGi9FADLQ3gXGpX3tst1B0tDL",
        copies: ["1i8ISu6PQhwyboq10XdJLDeAVxfn6cKjk"],
    },
    {
        title: "22. Russian Club",
        keep: "1dJEIH6VFu0AzLh-J1BHdaaQs0psdSoAX",
        copies: ["1JroBJGZ4vOS46iI_wO8msqGuTP70D2Um"],
    },
    {
        title: "23. Foundation for International Medical Relief of Children",
        keep: "1CG5W-D3BseCqC5zOZ-JBFqleiPUZgzm1",
        copies: ["1qqLqZxCNSxahZvKof6nNgEpIS6nyy-iF"],
    },
    {
        title: "24. Hopkins Ingnis",
        keep: "1-ltVFmfacCGxnPAUAa8haBBWm5RmGYpJ",
        copies: ["1GHvBJ40ZAhqlIwTfHJ0aWPPTlOoe3kwV"],
    },
    {
        title: "25. Hopkins Innovation Club",
        keep: "1lSX9r9Rp9ZIpXNcXnFreQlSHxrTYfSYz",
        copies: ["1OCz18GsWpC-MVxli2afSNJffzvn0VFz0"],
    },
    {
        title: "New Student Group Application Spreadsheet",
        keep: "17MmdEMKiMc2GAuVi-IjStiX67WW25BIu",
        copies: ["1tachcYD3-ZeC68VHJPVCmxEyf7sqjfKy"],
    },
    {
        title: "Student Orgs Attendance",
        keep: "1s9ekepTIJJlo9X19roV2F8MD9PRT12FR",
        copies: ["1voMoofQK64WjnrhkTqTnory5uHacFhOI"],
    },
    {
        title: "SGA-B-1819.02 - Co-Chair Bylaws Amendment Act",
        keep: "1_mCmb1fCL5UQkkHIOAahxHBm1wI3IqxM",
        copies: ["1ecfS6rOw6jTyQx7ZlFVy_U29fJa5vrEpF2MOhFLe4zo"],
    },
    {
        title: "SGA-B-1920.00 - SGA Tabling Events Bylaws Amendment",
        keep: "1XsmQl1x9VXJGOFZ0lEI4I9ArSUt71M0J",
        copies: ["1-x_9kAMms0ex9B8IQHssuO6rySqA5SzqyxpXjNTnsxo"],
    },
    {
        title: "SGA-B-1920.00 - Women and Gender Minorities' Caucus Bill",
        keep: "1Fok6iTLC8hjAqPb4KK54NbV_yxAzRuQi",
        copies: ["1P6ncgQ65ckwD_FpYl4p01PfhFYqXNa_4jkqj5pOT_yQ"],
    },
    {
        title: "Board of Directors Amendment",
        keep: "1WlEodoLmgHsVhNcg9DVXXCYWvPs4UEHfqdATPojvJxA",
        copies: ["1_AtVtwQYGpUX5sXdiEkOBdrbV4u1kcZi"],
    },
    {
        title: "SGA-B-1718.03 - Monument Quilt Funding Act",
        keep: "11jULVMMoRrgg9bYZgPJh-R09YKqmETDK",
        copies: ["1svUAUtt5Ytl0Ts4YNTq4IvAMWuIZ1fxg"],
    },
    {
        title: "SGA-B-1718.04 - Stomp the Stigma Funding Act",
        keep: "1f-eyG_iYAPLaZdyeL_QzZrsHUn7SsE3h",
        copies: ["1GIaxVqlNpnFqAvCYSC5W5VAhsBZeLfDU"],
    },
    {
        title: "SGA-B-1718.06 - African Cultural Highlight Act",
        keep: "1i5KlhpwMX3sXUmD3I2pbXKeRnHp56oPJ",
        copies: ["1Ib0-w7-LRjYPNJH7KQzccZGGuEP8slmlaooLHbpTrSI"],
    },
    {
        title: "SGA-B-1718.10 - Blue Out Tailgate Funding Act",
        keep: "1lAPCvfeQug1SqJ0UHpiCMz0xYY5dhHOK",
        copies: ["1m938dXcThosW-9InEjjGxuMsiX_L8LiSOea-f_mShqA", "1mlP40EO01ew-c7KXL3PGSlrgjrnZmO1v"],
    },
    {
        title: "SGA-B-1718.11 - UMR Borders Funding Act",
        keep: "1JvIVVCAZjO5THlb_J2Hylprd8VTsfTp6",
        copies: ["13FDQo_l2-XdAdRCZruDl7nl0iVlzHIdHdKABW0btE8A", "1dfBF9YJPdg8NJrH47xleidLye4ya0bvP"],
    },
    {
        title: "SGA-B-1718.12 - Rise Up Funding Act",
        keep: "126iYDhCDVkTjPCszSqkc4SXRU3dvq63n",
        copies: ["1BP-VDdCwynCXdDLIcoxEcMeyRU42nk_AES7959sDqiE", "1WZ8VkSZl4bYud792T_9ozt5K6tlpus8X"],
    },
    {
        title: "SGA-B-1718.13 - Sash Dil Se Funding Act",
        keep: "1-Vxb2V259Z--LaE5rvvv5CQgIrw2rOsr",
        copies: ["1OjidVizjygEUOnmsmxxQpmrYCTgW9QSklyNvtmnLoQg", "1KCH8Uu530dNQ8si1vUVZgNBbRN8Ew7n0"],
    },
    {
        title: "SGA-B-1718.14 - QuizBowl Funding Act",
        keep: "1WXwmIEniWQlTYxO_xA-rV-tDZ_ItHpBP",
        copies: ["1iLAjEvX4MjlG8YtED6b2dbg42-IlOAiB3YEiDKTpWGw", "1E5WAPCxCViXJUB27cDRb5_aa9u89d-PF"],
    },
    {
        title: "SGA-B-1718.16 - Zach Steinberg Memorial Tournament Funding Act",
        keep: "1vghvEwJn40MY-vEZQWJljdGK7UwYxMxt",
        copies: ["1lxAyfLcx-hbfiQcjRm-lZzLWPw3d2C7dCh1MQJB6Z40", "1DLW7A-iimwFg4qX2J32lSLA-fLQC96rz"],
    },
    {
        title: "SGA-B-1718.17 - TCO Hatch Funding Act 2018",
        keep: "12hmrWhmgIePWywL-2zdoQg6ZADI5RhNh",
        copies: ["1f49ORKdbkXeMeRh5FQU2-UwX3oW2-romqCbRqNRnoS0", "1w5BrejyIlI8iRmQFMS_VWkN5DOrk-x3b"],
    },
    {
        title: "SGA-B-1718.18 - Humari Awaaz Funding Act",
        keep: "157_EZjAwfV-Lr-SZdtH8oPOtlUgyqHbk",
        copies: ["1FXpRzfPIAo8kiMgO-44OwLKsCKgZbQKrglxxAl0zcRE", "1ppcLSn_xI7bVLl0aGo1lCZJae-55TIMI"],
    },
    {
        title: "SGA-B-1718.19 - One Love Funding Act",
        keep: "1Zg3ThMTHe9EJanFfX0vgk186OuxoxmUT",
        copies: ["1B2-r2EoWr0IE_GB1rZqhWAq9pPQsCdhn3mVbN9IHhwU", "1jnAes0zd2kqahKESn1rvSjK83YtidGZw"],
    },
    {
        title: "SGA-B-1718.21 - Dsaga Funding Act",
        keep: "1vuOI6RWbktVRm6vprXWQq-0gVVqF-eeL",
        copies: ["1Dx8chwmBpM6hTT3XEckY4TvwaIxbeEb2i9Ssw5oJRow", "1NFvaou6khWpdcCc5F2HfzARNaYAn7Mwl"],
    },
    {
        title: "SGA-B-1718.22 - Stem-leads Funding Act",
        keep: "1Cqdzhf-qtkIi1ikJ5TnI9rUPlQRmB8Rm",
        copies: ["1GkLaSKnudV2VlvmKDhu6UG35vCUdXDrNeTyjof9M9NY", "1ydPv9Vez4hJAKvrrRuJfWyYJJKDR66b2"],
    },
    {
        title: "SGA-B-1718.23 - Fiji the Push Funding Act",
        keep: "1E3wj0CEP2R-yLU5wjjSW9W8x92Np1mIm",
        copies: ["1Wy1owULicjeVKgCc1UVJkS5hykirK87tO2kZYDrmptg", "1lBQuqiBCJfPjJxyEQos_bDjuMwiDPVux"],
    },
    {
        title: "SGA-B-1718.25 - Engineers Without Borders Guatemala Funding Act",
        keep: "1jbLxB34A2k86PcYJ5qPdaSESFutHNHCB",
        copies: ["1jT_CMSkVtQr7LP7m8mvgOSZZHXymmE5cS1depQNNmbE", "1BVKaknvWl0H3FJK4-YYNVncnEbEju4gX"],
    },
    {
        title: "SGA-B-1718.26 - Consulting Club Case Competition Funding Act",
        keep: "1PlxgM3qIwFJsihu9PKJSqbDaQJBbreal",
        copies: ["1lpaBP6vlGLj60AuoIaeaDJtSdQU0EuqnISZsFzvGbm4", "1phEwHaH3sTJGwmhTPTc44yCutI4hI-V6"],
    },
    {
        title: "SGA-B-1718.27 - Slam Competitions Funding Act",
        keep: "1BOqvU4ETpCkC1_CzS5GlNGofXjxR_2H8",
        copies: ["1rAOghxtteP6UBo4Ky-TOFKDr8q003tQW4IlfiBAVddY", "1Mat4GEYhsev0f0cFZmLSz1cRKSrdB9aK"],
    },
    {
        title: "SGA-B-1718.28 - Spring Fair Funding Bill - Tabled",
        keep: "1qyMLI3BrM5-BGqTLP0Gzr_Qqv9kt0ofN",
        copies: ["13px8MjYC3ywBFAZKOXBCRa0LuGqryr03p0TX--pX1EE", "1jtyDCUgHe29RMNPst6Dfg7ZsbvDUkO8-"],
    },
    {
        title: "SGA-B-1718.29 - Jhoc Funding Act",
        keep: "13vNgWq8xBSUuohLiuCduqE6wHBoWck3n",
        copies: ["1J2K5By0DNj0NJi79MhzfhvQINg3-Vlwxjgq8Q8lOL1Q", "1AGJliTw-SuoL7Cp17Z0YBojDlPIVQZZN"],
    },
    {
        title: "SGA-B-1718.30 - Columbine April 20th Funding Act",
        keep: "1mV5zJArPy1Mt-lRwSdLer_5KJHKDUQhC",
        copies: ["1qpekqGCG_15weVqsXkyWRh_MsImmuLQnvLuJQU28068", "1lCIYY9eenz6zE2f5bZ4IpiQm-JlqDnd7"],
    },
    {
        title: "SGA-B-1718.31 - Temps d Afrique Funding Act",
        keep: "19xUWd1pzt9rZwkdy3VduluFK4acpqyjp",
        copies: ["14NPmVVpQdjMPUYfT-ipUouAdVeF2kN0HS2G8L4beRkc", "16qF9k63seAjYvK_TOJHMSCLfiTwCiIR-"],
    },
    {
        title: "Fu Funding Bill",
        keep: "1OlGS8AUE-skKUhf0ptfx042Iin2pxWd0",
        copies: ["1WO8yY7LmWxdWJHgulHAvdkF_o5VuKrj-JRMOX_hSu9s"],
    },
    {
        title: "Senior-Week-Funding-Bill",
        keep: "1ze2i1qEBoFUR_r61FL-XQIXms-SFp4Xu",
        copies: ["1Aj_M7i1jXZ25ZEzSlRPwI6msS1sltUECjTZyXottiVY"],
    },
    {
        title: "SGA-B-1819.05 - Fiji the Push Funding Act",
        keep: "1mkvCRc8lMlTmv6zT_HSqbdb9wlT1xI_I",
        copies: ["17jADQ0cn3ydyQ_8jYj3A9G1QdnA-xmk6_nSpJWMrmfE"],
    },
    {
        title: "SGA-B-1819.06 - Hoptoberfest 2018 Funding Act",
        keep: "1o0pF0EvGrcPSXW5hfcZ1gUkTln2z1j2L",
        copies: ["1VPNy7OlQKdywRgLPqOrWDuKz2l89QxDFrShW91rdYO4"],
    },
    {
        title: "SGA-B-1819.08 - Ideal Funding Project",
        keep: "1S9W3eCIGTWLlXOfuF4jUaD9eT_m1zYrQ",
        copies: ["1VW5ULbwNBE-qOpWK35UeTT6rpv-WiWN96I3XdWvg6vI"],
    },
    {
        title: "SGA-B-1819.09 - Semesterly-HopHacks Outreach Programs Funding Act",
        keep: "1vAJfmhizpHtRY9EkkL7JZifB7DS3cWJa",
        copies: ["17XszQODzQecXX5p8Our1jRFpt9vJJXA1IxKIcbxEDtA"],
    },
    {
        title: "SGA-B-1819.10 - Brick Rally Funding Bill",
        keep: "1dYN7FuvmCFgwM303iZQb-IjgGZTonQTH",
        copies: ["10ktLxFlpCp9764NmjYn6axVp2gEiXnTo7p6AAwPMHaw"],
    },
    {
        title: "SGA-B-1819.12 - Healthy Hopkins Initiative Funding Bill",
        keep: "1iEZTLgla6H7qnArn9_C81vugZ1pXGqEa",
        copies: ["1OB3n9U2oSNfJs4zTyibA-orGfBYo2AyihP7hV-Hc1lk"],
    },
    {
        title: "SGA-B-1819.16 - Blackout Tailgate Funding Act",
        keep: "1MQZENih__zGaZRgUEWlTmazVi8WJZ0gF",
        copies: ["1thhOg8hZsVrAlVhHjfRdywC-c2dHJFVFWaSO2eMK0wE"],
    },
    {
        title: "SGA-B-1819.17 - 2018 SEA Planet Runway Funding Act",
        keep: "1gPeAuRCyHYSRCassA0VVAV7TmdqaoURu",
        copies: ["1167Xu_Sze5LcMX9kq-tNfxZLJkOCF-C8FU1To1gH8TY"],
    },
    {
        title: "SGA-B-1819.18 - African Fashion Show Act",
        keep: "1hGs0y74ZogxU8Z7Mb8c4L02V8ii1Oaby",
        copies: ["1-IR6G9HulfnLvS56fz9pFG31WSY5ThqtTU108EB8ovY"],
    },
    {
        title: "SGA-B-1819.19 - Culture Festival Funding Act",
        keep: "16QTuNPHYE3Vz7oIKEfmD-ZsHo6M_9q9w",
        copies: ["1ub9U6yKENdqy1T1nfm4jztDp2nGTCnypYMOU825Is7I"],
    },
    {
        title: "SGA-B-1819.20 - Spring Fair Fireworks Funding Act",
        keep: "1MdZCIMDfeBVbJdPwlNBnx08jystB_FSQ",
        copies: ["1RsEMRYhxojhF23wuQBpbnbg8U6gO5h7V4v4Gy1I09P4"],
    },
    {
        title: "SGA-B-1819.25 - Community Sledding Act",
        keep: "1HsiRCMdZkYgikvgIwPf3rI8AMvi7zFnp",
        copies: ["1_6iykD0KX0HACVPMhHjlQqmP8UO-S1gAsSL6eCTY_rg"],
    },
    {
        title: "SGA-B-1819.41 - Airport Shuttle Act",
        keep: "1KGRYAua-hf__jIeeDvXHlADpTVdqCxsW",
        copies: ["1_12O2pxo-WdB9TO67S7_Sgdw8yLpKzS87-T0ueXyUEw"],
    },
    {
        title: "Activism Fair Reimbursement Bill",
        keep: "1iBBM0ztAaLLx6HYAXIshAsWNbmjJzNOo",
        copies: ["1L2FessJfVXXMtnoFTsGdnPxV1D_voNyRCqeOeG9zuqg"],
    },
    {
        title: "Hop-Thon Advertising Act",
        keep: "1_dDJPTl3NlXtkO1ksFSwtxT8XVIiUhWw",
        copies: ["1mh8lTXr06NYbAimTTk9wer0fe2rssc_QfGHju-pSSPo"],
    },
    {
        title: "SGA-B-1920.00 - Fall Wellness Week Funding Bill",
        keep: "1bv19BUmeDCKJv9tmx03AMt7FBxMx0h5p",
        copies: ["1K1Sz8Kn7jonNf3Sqaw0zFT9gEm8haptAgjNEFYylAps"],
    },
    {
        title: "SGA-B-1920.00 - Green Jobs Panel and Networking Session Funding Bill",
        keep: "19EytBjogmZMLgcOD02JzwXicYmjZTEHm",
        copies: ["1AuT3-qeiee6A0BDnYCXNgfTaMiiQhp4f_k3Uw6pXUug"],
    },
    {
        title: "SGA-B-1920.02 - Retreat Funding Bill",
        keep: "1MlJrWfxNzy6pAt98OCkusMvav3oZhF2H",
        copies: ["17-etI32csslqRbd0lZzamLytyS5N2FN0--wvb1rUpqE"],
    },
    {
        title: "Phi Delta Theta Crab Fest Funding Bill 2025",
        keep: "1J7uN_g7rEIclfKgfFKqzaQGfgA3ZgvfYT0_sbv-ZIVw",
        copies: ["1Tr0GYt-yWRGYV-5g03clC1QtEYnep5mq"],
    },
    {
        title: "Pre-Law Causa Bill",
        keep: "1JfWEz5QX-hMuIz0o3A2812BGB1YjgEo6",
        copies: ["1RLQb06p1mKDZipYGwsoPvai1gDBvBpfC"],
    },
    {
        title: "SGA-B-1718.02 - National Voter Registration Day Act",
        keep: "1Zr8hFjJY7dXrKvYn-uuCCB008DB-E1SE",
        copies: ["1m9kiP5F8whoQ4o8ZdBFnUjNs_3l1yhds"],
    },
    {
        title: "SGA-B-1718.05 - SEA Planet Runway Act",
        keep: "1CEx5CujZmy8n5SSGn7FKMkEOitBmoalD",
        copies: ["1rQM8WrGvbWyb-aQF48H2wEBqU_GopQiM"],
    },
    {
        title: "SGA-B-1718.08 - Finance Committee Amendment Act of 2018",
        keep: "1g4AYJeyw6AW9iDewqxEAyGLduVK3ylKM",
        copies: ["1m6Mli4Bb4ZjE_cFzosX6qr59XWFOXn6n"],
    },
    {
        title: "SGA-B-1718.15 - Strut Fashion Fundraiser Act",
        keep: "1TCXqWWPq4_eTYBvlBfhzgi_o4r0Dl0lD",
        copies: ["1Y0dUrGo3IXjcIiYVlcQwtykIIhWUciZvuIArAwGAfmM", "1piw8SxATq2QIF0D7lSO9lBqX6oBiubj_"],
    },
    {
        title: "SGA-B-1718.20 - Tobacco Survey Act",
        keep: "1_NtF9zFnFFTKs9MX2ZBGhIiHmDJ6nccs",
        copies: ["1yYzA_SYEgwhMcCaCCpTBsjykIe4uKX3EBv_h4QxOvHU", "1ZnuTjp4aJziZ9L6Sk2dOoZ26_lRm7P5s"],
    },
    {
        title: "SGA-B-1819.03 - CMC Codification Act",
        keep: "1A6oa3N5LpIUpiB23vjw8-AYX8noU6ppA",
        copies: ["1EmV4D9Tyt2i6XUEIQhZX4PPzj3ruW6FRJxiIwyCREpQ"],
    },
    {
        title: "SGA-B-1819.04 - PRDC Codification Act",
        keep: "1nvpWSzAEVc1Jmmh0EOzC_jdFmTkeSAka",
        copies: ["1diA0lkHc86whsfDDF3Nvte0yus1c26x-3y_umt8w3SI"],
    },
    {
        title: "SGA-B-1819.35 - SGA-Black-Caucus-Leadership-Ammendment-3",
        keep: "1aCGXfSwLC0RtGbBBOVeBhVSe-WD68-Ul",
        copies: ["1WYRvhScqtc--sYVPyizIZ1c-pi0RdcFt"],
    },
    {
        title: "SGA-B-1819.35- SGA Long-Term Ad-Hoc Committee on Student Center Feedback Institutional Collaboration Act",
        keep: "1rzwxmj7YEuohdy3IC2vVKScNZb3wBL5K",
        copies: ["1OsAfO5HRjiqYu1j-5xp_o88qv8MYll71rBJ1pReSJCc"],
    },
    {
        title: "SGA-B-1819.40 - DC Monument Quilt Transportation Act",
        keep: "1IZCbOm2OLEru60_D3fsgjOSS5a7vRv_-",
        copies: ["12pxoFizngkIlzirLlrwQsNKFcuzYLM3w5IqpOGGTRLU"],
    },
    {
        title: "One SGA Bill - Passed",
        keep: "16tbohTFCz4aiGwQO-ySvHarczVm4pSxQ",
        copies: ["1zqizNVgZg7kYpxku3rMz6vqLmJMN6aUsLBuBRNjK1Rs"],
    },
    {
        title: "SAC II",
        keep: "1p5LFgC33rcv6pkNK5xltbT-kGovldfSB",
        copies: ["168tY4sJ6_P3QGqhhYcWyg_NeUrVdfCIbM2zSBwlRYRI"],
    },
    {
        title: "SGA-B-19.20.00 - Bill",
        keep: "1YOeEiDxItaxZT46lOiGEwBM3kR3M1BJd",
        copies: ["17SCBEy-1xYetumqLJZ0NXmZjSjG7Q1LoCVxEbC732_Q"],
    },
    {
        title: "SGA-B-19.20.55 - Bill",
        keep: "1dj_G827BOp2Da5LBXRGIjdjVzToumGmz",
        copies: ["14ebuZQlhT2ZafGX6O1q__VOzDJL_6TTiExuIRQsAhhM"],
    },
    {
        title: "SGA-B-19.20.56 - Bill",
        keep: "16v9ympf9LW-nNMl4bj3bCIwl41acdgo2",
        copies: ["1qOzVwS4xYYWhdBxkZKLnXcPgYjxmV5d8c2pAzdQqbDM"],
    },
    {
        title: "SGA-B-19.20.57 - Bill",
        keep: "1zFGRBWAS1rerYMeg4hYQrpyJExniW0Ik",
        copies: ["1Au9dGL1sQPo5suzQH4ozcx3U7g4RpvYZjVFvqaU3nzM"],
    },
    {
        title: "SGA-B-19.20.58 - Bill",
        keep: "1YCHl3glJ18QI7RvmWWBkQ7j6hHxOCKTz",
        copies: ["1CVopJR7IH67oXge-CFYiihYs9J9d4ykGAVGbK_dOMM0"],
    },
    {
        title: "SGA-B-19.20.59 - Bill",
        keep: "1CWZKzRym44cQLVWOCkR_vgPR3zxUTxKA",
        copies: ["18P-lwQq5yVnu7U76MJuxqpZsLkyRWaEF855cC0z6mwM"],
    },
    {
        title: "SGA-B-19.20.XX - Bill",
        keep: "11jCHTsXgYCk5ixk9hk_560ez61mJBIb8",
        copies: ["1TcrvvhuSpQwtIwyJP4xaUJN0XpY5OL5ETfyD9J-eUoc"],
    },
    {
        title: "SGA-B-1920.00 - Reproductive Health Needs and Emergency Contraception Access On Johns Hopkins University Survey",
        keep: "1ugtFyhOmwHgxAixtj5SRMpKHXAbaRSX1",
        copies: ["1ydO_4YmNAs_xA2feKiK9iWkE9zUd0sVsL-0E_KcVkP4"],
    },
    {
        title: "SGA-B-1920.00 - SGA-GRO Regular Communication Bill",
        keep: "1rc3YFPpBp3Z5OHsZa6qAPbXcUZkbHGdA",
        copies: ["18qNOGnOgLBFwaVUDtaGgqxsIvGjbP31s7V4pb420xgs"],
    },
    {
        title: "SGA-B-1920.XX - Absentee Ballot Party Cosponsorship Act",
        keep: "1u-NC2DGczBvEcHlRU59VsspzHWaoKD2y",
        copies: ["17kw7RMnp9hBFHdsYAXWxeHV_i31Rgm1MGVHPdp_29Ho"],
    },
    {
        title: "SGA Communication Act",
        keep: "1L_kH0cCUjeVFEhw8_OlPiQIoiwuI-Gr0",
        copies: ["1WlJz-6cquATIkYm5DWkcDhraW6c_xjo4XvuygGpJggs"],
    },
    {
        title: "SGA Livestreaming Act",
        keep: "1WSff0_v8HQiTI8ed4PZTAdhek-5UgeP6",
        copies: ["1LFKKNBDURLPK1rogly2mOTuZv7lW0ukiSkNucKk5N00"],
    },
    {
        title: "SGA Transparency Act",
        keep: "1CvbaDxJFOC-D4ADIIneeDWfZXo9ccJoI",
        copies: ["1dtQKl8z3-bzl-84cZFldTBYtJ84KR1MCH3sff7QXjzw"],
    },
    {
        title: "SGA-B-1718.01 - Rules Bill",
        keep: "1M38N57u_QxnlLCa6tn7Vs61mHD5oFddV",
        copies: ["1kdeRkiPOJVAJdfgFE1JPt5IZdSfrFcQN"],
    },
    {
        title: "SGA-B-1819.01 - Rules Bill",
        keep: "1stGDtDFG3IO4-QuUduIAdIsBXUyL9Dvm",
        copies: ["1PtVnFzCmlbFTvuaYUPD5pYJWY-By-kSRXKJv54W8tpY"],
    },
    {
        title: "SGA-B-1819.13 - Rules Bill Amendment (Moderated Caucuses et al.)",
        keep: "1T72-5owQ6CNm0qWTWRmnmIj7NCyWHFUv",
        copies: ["1O6y3irnFo_zy6TWxTnEz4qzJsQlbNGFmYJBwKnKV3bU"],
    },
    {
        title: "SGA-B-1920.01 - Rules Bill",
        keep: "1M8yD_lwqFSPA9hJ73D6h30t-bdAEP0hM",
        copies: ["1ODyGdZvxBC-0odWLTpaGH6P3M_JEt-8vPEwwSn5cXR0"],
    },
    {
        title: "Committee Memberships Meeting Times, 2018-2019",
        keep: "1pGjH6kFkRIzJDFCzlzJOsFO20idcBA-g",
        copies: ["1KZosLvFJrjfIRWdTCatotSnS_NLBM8PteHi3kg1kH9Q"],
    },
    {
        title: "SGA Fair Elections Fund",
        keep: "1R1SVWnM6X0TtzSvEh57WYcljop8a9Tvq",
        copies: ["11vgJkDLWhjrMQxRG15atAIrbApStpc1AGjrqctuvC_E"],
    },
    {
        title: "SGA FY16",
        keep: "12qBv3eMRl8mWJVUKKKjHyZqtqoI10rLo",
        copies: ["1Zo2ftI-sE8ifGATIMp6lOVBf_Lad0lXI"],
    },
    {
        title: "Rental Equipment Agreement",
        keep: "1z5IcY3HPob9AQehjCXhEUzPQ-YjUzpzN",
        copies: ["1uGp5h2rhr2ObYqvfXqDmF9M3M-8xxf8v"],
    },
    {
        title: "SGA FB Portraits",
        keep: "1wIHw3k9wAwPHzOyXTBzQxXlL4KoRkANF",
        copies: ["1wV1bUXH52qUdRAL9v-zSjI7Q4ztzyGkD"],
    },
    {
        title: "Freshmen Class Council Meeting - 11 05 15 - Minutes",
        keep: "19vZCf19SVA3R9J6k5abVTjis4VNW-vax",
        copies: ["1kzTL-muURyzINLclt95qkzBpzT2OeNVc"],
    },
    {
        title: "Freshmen Class Council Meeting - 11 12 15 - Minutes",
        keep: "18LSPU0cXxk6y2FVbTF4S-R_dly4A8Yg1",
        copies: ["1Fl2Qp1NQShyhEy7gz-nh36uPkCnnXtPc"],
    },
    {
        title: "Freshmen Class Council Meeting - 11 19 15 - Minutes",
        keep: "1dH6QFQh3mFwT4dsYOAc1bze_-K4HY23r",
        copies: ["1krUyPWcn-V8qKYg0cjyUVvfV0Zss9-B_"],
    },
    {
        title: "Freshmen Class Council Meeting - 4 7 16 - Minutes",
        keep: "1-yziDTvWPtPsbAW3y_vEFyAFz8LviHsa",
        copies: ["1a5L6m2aw0Fp0AvG3t5xzEUOz4hAZUkQu"],
    },
    {
        title: "SoCC Meeting #10 Agenda",
        keep: "10-NT_PH9sORk4cKXqfTB-p-XMqYYU8TB",
        copies: ["1uF8aXItNy35ZB3LiUk5ZQWWwnV3TcDqL"],
    },
    {
        title: "SoCC Meeting #13 Agenda",
        keep: "1maBfPlaim3imXQtkRU-fn3gFlrDXwbnT",
        copies: ["1W08PrhPrxJogPbl7J3LiqEpwJzWBTcpC"],
    },
    {
        title: "SoCC Meeting #2 Agenda",
        keep: "1SxY-9FiG6sxihyPUY7rMlJ_xNw7fN0nz",
        copies: ["1XBL1Udni4O_h0uRJH8Krhre8r2Es4QM7"],
    },
    {
        title: "SoCC Meeting #6 Agenda",
        keep: "19wlyKWhk_U6QAMWn4g-FpeGWNDX9gsq7",
        copies: ["1LMetqfksiuF72DZlt9Ns51HtaOfldFuK"],
    },
    {
        title: "SoCC Meeting #7 Agenda",
        keep: "13EDXUTmDWM8GUCc01cx1BhLOYDkZ_H18",
        copies: ["1BDHv0-qSWj80lqVg0_v6tA54GAuYhxZN"],
    },
    {
        title: "Minutes - 11-11",
        keep: "1igkMbV3cdpH3LUTNQVaDFgN0syQ-71FO",
        copies: ["1VEo0g9exRAFKgh4mJ-50NEg-ryrFaW8j"],
    },
    {
        title: "MinutesSOrgs#3",
        keep: "1_-m-SorggcYT4Tnu3_ADjGKmXXotwOD-",
        copies: ["1bXVCvN5LeXPbm6QK8MLYRM8VTWYMdR0A"],
    },
    {
        title: "CE Meeting Minutes - 13 October 2024",
        keep: "1UtGUNoNWCyjpO5hWwqtIqt9jzq_TBZLl-HnXvSb_tWk",
        copies: ["1JYMfqGJghHPidyLER8DhjCDvaE0NT31y"],
    },
    {
        title: "CE Meeting Minutes - 14 November 2024",
        keep: "1slEf9O5HFpWeqbYgkHL25Pq8MT-kII0-f845MQIGhKM",
        copies: ["1bbWuUogqQrJZHaJTCYgzFB80if6vvhcO"],
    },
    {
        title: "CE Meeting Minutes - 27 October 2024",
        keep: "10M6dslPRDkFWXQCLZGFD0KvvO2TcbSHqSiEJlODL_Eo",
        copies: ["1vIehmaUPN5ynLiOD4Gg6s2MCwZ5haqIq"],
    },
    {
        title: "Senate Meeting #01 (9 4 18)",
        keep: "17mnvU-0T0cJMnwbD01O8E-pPK5iDsAln",
        copies: ["1cyxCc72d7qzpotqkwp4Kqri4YN_MYHdqFdKo8EgVKcs"],
    },
    {
        title: "Senate Meeting #02 (9 11 18)",
        keep: "1ef1sMYiKkcN6E-q56t9PSLSnG7ar94yL",
        copies: ["1dgCAY68I6hWQFyko6k5tf8rcVAPVHfBA8zoX_vRf6dE"],
    },
    {
        title: "Senate Meeting #22",
        keep: "1AMv5LlTEMqxoEBVTd3kGEQ5wFS6D9kVrUnGGaGK2Dek",
        copies: ["1d9u81kfv-kdjMi0-n6K-fvz9co2MaJ7h"],
    },
    {
        title: "SGA GBM Agenda #2",
        keep: "10Gu-_3o0IZVssfcN-6T62bhfm5Ih41XjDB7bct7JXuM",
        copies: ["17S5grhcEihp0y7eOnw1_8pN1Dj-Y6-gxs5gARFsrrq0"],
    },
    {
        title: "SGA GBM Agenda #3",
        keep: "1cXlcULZd-uR1yilUE_VO9trpeuaeJ5V70IkZcbTHySE",
        copies: ["1gK68WfsxDERNuPxbwOJ6fG4RkrhYYEbA2n5dTDBTOG4"],
    },
    {
        title: "Hopkins Threads highlights diverse student fashion",
        keep: "newsletter:2014/05/hopkins-threads-highlights-diverse-student-fashion-10859",
        copies: ["newsletter:2014/05/hopkins-threads-highlights-diverse-student-fashion-40532"],
    },
    {
        title: "SGA discusses topics for dinner with President Daniels",
        keep: "newsletter:2018/10/sga-discusses-topics-for-dinner-with-president-daniels",
        copies: ["newsletter:2018/10/sga-discusses-topics-for-dinner-with-president-daniels-5bd1c94155067"],
    },
    {
        title: "Final 3 Discussion Topics",
        keep: "1Fj7z_AsSBU5INcOM2OYbfn4WGo1zjZ4n",
        copies: ["1zMiksZ-Rwi5lcWtN062-OApGRbGgIPvBJuQ4nrDZ_4E"],
    },
    {
        title: "9/25 - Meeting w/ Prof Brodsky",
        keep: "11-p5Gk8YNhPbKR69CLgFU-4W8viyWQazQ502aum9LZo",
        copies: ["1x_0P5HVXUkuWUj9sbpVgUdk76p9cUbuUIpXUMmAo_KQ"],
    },
    {
        title: "2018 19 Daniels Dinner Briefing Document (Final)",
        keep: "1fpluwKiV3wMYYubNiFAIrvuYffHnePX2",
        copies: ["1YAmnYeahKzeX9D_JaDcTLLJTws3F0T6_WO1TynQApOI"],
    },
    {
        title: "CMC Confirmation Slides",
        keep: "12ioh17PflF-c6n6W3YPpj21wqettHChU",
        copies: ["1VEk0RE7xhNZoTH1o5Zidl0X4XKbVDV55KzCAiiKIegM"],
    },
    {
        title: "Legislative Trip to Annapolis - February 2019",
        keep: "1SJuzw2XcJig7s8D44le5fx4iv8xgxIYS",
        copies: ["1ZieIaVLwibk3wWmEyhx5edVppxCmXBmfo7UDwH0KoHU"],
    },
    {
        title: "PRDC Nominations",
        keep: "1D_3AZxsEM3qh6UODO0lEe1E6oovacfZL",
        copies: ["1U7_BH0NCuzAaL408DaDvpBI-MYw5LOQpDwy_RAv4O3A"],
    },
    {
        title: "Student Center Project Conceptualization",
        keep: "17YVtEKz26sPSqcOKTmp-XEclwQKv8vkx",
        copies: ["1s81t9zf8tFdWTC9yO_fm9Baqzz4CmMXiNXMFxYR4VIQ"],
    },
    {
        title: "Academic Calendar Changes",
        keep: "19A1PPMAuFgAiZXuSx3XXV9k1GUBWLQVC",
        copies: ["1CMyo1zalyCk5VYWIP4mGkDn4R5su_i3t3L2QSdF4RV4"],
    },
    {
        title: "Freenters Platform Q a",
        keep: "1qpcPHPbn4mQwpqYMs6rM6VnIY3scCsmJ",
        copies: ["1HwN7UDih8Q_JiY5ZLB6dRu1RZYsU6k4o"],
    },
    {
        title: "Copy of SAC Guidelines",
        keep: "1s_8jPgxLZXfkjlM8JtV-PukWDy8swdDE",
        copies: ["1te1DpBaArLHR-m3lChHKSmauONjn55eSaeuWmzkF1mg"],
    },
    {
        title: "The SGA Handbook, v1",
        keep: "1gpVu23Q3fWitDIv2cJyjcW1VBvy5ckIV",
        copies: ["1pFLuDliW0xPmPauE1qqmkdnw8nO_evjf"],
    },
    {
        title: "Final Report on Tobacco Survey Data",
        keep: "1xtcl985yx188aTMYvMHKUXL1yuLAw4s1",
        copies: ["1YBit-AdQzZ2722gix0zCYLQEW5Gtz-I3"],
    },
    {
        title: "[PRDC] Report on 2018 Referendum Petition Data",
        keep: "1AeHKOGAI5mv0ZZ89K_TnXhtACChw-tnR",
        copies: ["1B4_ufO4KJNPtL8f-jFdOY0TYJia0Um7hY_w6L5nLJ0s"],
    },
    {
        title: "Copy of SGA-R-1718.08 - SGA Powers and Authorities Resolution",
        keep: "1qN_wf5K99hB59mzhDOmlcmAF6GHIn-j0",
        copies: ["1PDHxjP53dzzGQiK3ngrx4FSBHOUK4Snr"],
    },
    {
        title: "SGA-R-1718.02 - Smoke-Cessation Resolution",
        keep: "1FWsLBoDq8_veHVXQGNeq7J-X9Dpb3guY",
        copies: ["1JbruFY-AjMehdPqyvwHyeScFej4ZBcxi"],
    },
    {
        title: "SGA-R-1718.03 - Pilot Resolution",
        keep: "178CNjGZ4NjQCRiogJwTeohK7ZKhdlRUn",
        copies: ["1xwIdw8L-tVN01oc3PjYrO0eQWgMTuIzp"],
    },
    {
        title: "SGA-R-1718.04 - Parkland Solidarity Resolution",
        keep: "1VHIjUzOKjSw4yM2f8FMbQAOnPI9trQCH",
        copies: ["1wrqBNs7mQa10H7UDHM8aoyb_bT0g23NUqwmanu82byU", "1DBBfU4Fksgz2BffGsdb7l6GETF1qNjG-"],
    },
    {
        title: "SGA-R-1718.05 - Student Center Resolution",
        keep: "1JP8Xd6MjSH7mcwdLn_EkWNAVCvBpHZwE",
        copies: ["1lMhN7roPKHW1wGooQ5lfu_P4YRsZDGMpyrAfWPF3P60", "1Jk8-lWXZ7iBzuvu84stiedrzD1YUhnV6"],
    },
    {
        title: "SGA-R-1718.06 - Advocates for Disability Awareness (ADA) Resolution",
        keep: "1rNRdJ76ON1mXzZ8qxoQHYfhHmGlZ2U81",
        copies: ["13EcwOJkKMt0Qh4M0u0FKEp4EEigZysO-9LcrzE7ECro", "1zrfRw6uH10svdXhr25tlfDAl9WlHuqiY"],
    },
    {
        title: "SGA-R-1718.07 - Tobacco Policy Resolution - Tabled",
        keep: "1qS_TTbxC664P9k-x0xDBH1U-vCgMer8w",
        copies: ["1aYLrQM9RM159GLokYBEjBk5XDvq2V1FMRs3CHMYEQrc", "1DeL3lSc0QGWcr3pvl8rZS2AxZQQCS0iW"],
    },
    {
        title: "SGA-R-1718.08 - SGA Powers and Authorities Resolution",
        keep: "1VgTJn_C5tRoxL0F7ir2GgSaRZC7k95uV",
        copies: ["1z-eckpvwGVKzK3B2OdVJlEWKo6CtCfqNPqLsSjToKuo", "1mslnOifXcZELS5qG7qcbhtpNOv4Fr9Gh"],
    },
    {
        title: "SGA-R-1718.09 - Indigenous Recognition Resolution",
        keep: "1i-2bZK2wGvmXCX6yit3SYOXgy4Ajs6Rx",
        copies: ["1e-9CCMAn1tm5BesvHV3bPtBH6GYwPK9S"],
    },
    {
        title: "SGA-RI-1718.01 - Class of 2018 Resolution",
        keep: "1dfwUYuOIncf1JktoP2UqO1R3Qj5knBdR",
        copies: ["1LXOP-KCHOyvmwL6MzsEwtyCV1bjQvtwg-ynrYpMg-Lk", "1WLm89oOlONJ0006aKbiB-cRo0xdonhhk"],
    },
    {
        title: "SGA-RI-1819.01 - Class of 2019 Resolution",
        keep: "1Bqs9v_ScdALqOTP0OPvw9dT94jeikFi8",
        copies: ["1lAKT9LFoaGiDtTczJw9s7KdOt0yNFp64J807DUH6amw"],
    },
    {
        title: "Resolution Concerning Private Police Force and SB793",
        keep: "1r6l1M9z13FXsdKjEONUnKTyRcUbgdTDF",
        copies: ["1yy2UYc7paGGkpxZoCj2NlBWifRUF9-9LGOBVSqftxvw"],
    },
    {
        title: "SGA-R-1819.01 - Hopkins ICE Severance Resolution",
        keep: "1L_SHU42z_NyuTXWIwhTuw2tVP02Pb6Xf",
        copies: ["1C1MYR0k8Ke600Y6KiKuskrSo972uNDpsCTypgYKFNeE"],
    },
    {
        title: "SGA-R-1819.02 - Tobacco Zones Working Group Resolution",
        keep: "16yiFC4OzzlSpRccoXHMcDpGOWYmXA2fM",
        copies: ["14M9lb8Bt3GlulBds10-loWDhIrPgM62d8jT9xkKL-Q8"],
    },
    {
        title: "SGA-R-1819.03 - Refugee Rights Resolution",
        keep: "1HWA0aNbEDHXaA9K-GpFNxoXjx9LOoPTD",
        copies: ["1pR5AK4T2vTYNHotBacVcnqtHZnsfeHk_j1hakYqWIOg"],
    },
    {
        title: "SGA-R-1819.04 - OIE Resolution",
        keep: "1qa4h2i34k0seM-Mu8CaOfwSgDbR7yYO4",
        copies: ["1_Alct6KyZIwtnpqXhxSSg2CHqVwLdYYGDQXNQDGgv9s"],
    },
    {
        title: "SGA-R-1819.05 - Transgender Solidarity Resolution",
        keep: "1hclhjheH5iTF4-3JmqlY_5JAvmLZnq9a",
        copies: ["1uWqzZwYP-m5_djkK7JlYHHp7INvT_MMMzdqc0EEFaYE"],
    },
    {
        title: "SGA-R-1819.07 - Campus Idling Resolution",
        keep: "1CvCbn4hJhUSV4FezwtTCwJzhlifwWfuF",
        copies: ["1h7nIothutz5X9cms_qnXnCWAgsMMPenfg3abMzDY940"],
    },
    {
        title: "SGA-R-1819.08 - Private Police Resolution",
        keep: "1B_UUn2nHYxlajOV0cz6_jR7MDErczpbv",
        copies: ["1sscrNTh_6DVWb8Nc8V_pbI3Z9bt5UzpX3rzeQZudprQ"],
    },
    {
        title: "SGA-R-1819.09 - Sit-In-Support-Resolution",
        keep: "1GvbYX9OTXSpHP5z18OntnciTyRCuZgz1",
        copies: ["1-fNJV2AwyOsGUv6hOgabW8XRUn_iyqCs56KlMmxsMYs"],
    },
    {
        title: "SGA Transparency Resolution",
        keep: "1Tr6jPcUm95we5FaVAJc4lhos-gcvvbPO",
        copies: ["1kFKRAvqYyIAo4YjtE1EerQvVoJ2Lbcm_pGo76Ii303w"],
    },
    {
        title: "Kahmil Shajihan Resume - Kahmil Shajihan(1)",
        keep: "1DoEnpTCR2IFN-b5IKATJFIcFpUDfNnD-",
        copies: ["1Z870AndX5j8OaW0C5I-TwgLR_anwfUuH"],
    },
    {
        title: "Administration Faculty Celebrity Kickball Sign-Up Form (Responses)",
        keep: "1CLxAt4DZYc_wUgJtxNUwpMDdb4BV_meq",
        copies: ["1hp8dvnjzR2fp6Zt-99fLxi_FzaoGqvdc"],
    },
    {
        title: "FAS Reserved Seats",
        keep: "1M_rTnvoQmzhCP-WtrgPC6id-S0OhlV8g",
        copies: ["1v74luKtwLq3LwOFJeqU-nK6pxe39rDOO"],
    },
    {
        title: "Student Celebrity Kickball Sign-Up Form (Responses)",
        keep: "1rl7Y5oBQsD0-yVM6fYPBuL3DeC-ydTZW",
        copies: ["1vMP-cp_L4U-0j9SbMBLpBB0rBtwVmgUP"],
    },
    {
        title: "Student Orgs Acting Chair Authorization",
        keep: "1MlSLn9knKdGFoddCXnFQfK5vLci2r0Ro",
        copies: ["1CMsDg-V26L-okQuZgNvuXxhzq0Kzx2T3"],
    },
    {
        title: "Gorup Interview",
        keep: "1HrQf2mdsTNywPcZBnHXa1ME769G9QrfL",
        copies: ["1sCIINfnl-W0Mon2R3yQm3Mn5qKLFTFco"],
    },
    {
        title: "Group Acceptance - Spring 2016",
        keep: "13U2QuZmqz4QqIpa0W1Qxw7rCRGIdP_Ar",
        copies: ["1VBRhKTKs4bGb87-jlAoszz-Wu7ZLPq32"],
    },
    {
        title: "Group Considerations",
        keep: "12tVE4CoB33WhD22jeMN_VgAYsgznQi-R",
        copies: ["15ImHNx3e0QmdS5i_SzhOt_NpAfPgfDSU"],
    },
    {
        title: "Rejection Email",
        keep: "1Mo669yIJ5QdGEdcJuCnaIuG9Nh5tiaGw",
        copies: ["1PTS8G-JgcGw_qgL_WvMzwSVNi227E8TC"],
    },
    {
        title: "Copy of SGA-R-1718.00 - Resolution Template",
        keep: "1cdETJaFZnmPqhc_wcTcoVlX1GFyjG1Gl",
        copies: ["1t42iHxOXE5xTpHOh6hwx2z7UJnwtLOuy"],
    },
    {
        title: "SGA-B-1718.00 - Bill Template",
        keep: "1bQ62DoOzF2itW-v67ogmSzxA-2DS73Vv",
        copies: ["1QCvEY3Xr0XRJqpOESa-G_Kt10zlaZqUv"],
    },
    {
        title: "SGA-B-1718.00 - Bill Template (w o Guiding Tips)",
        keep: "1eeXFwgZQgAzAAO57gUQ8wOVZWZocqC8w",
        copies: ["1kc-dtAU3RoPXHSzRYCzJfSR5Wo6Gbz4P"],
    },
    {
        title: "SGA-B-1718.00 - Real World Bill Example",
        keep: "1ezX-jvKqUWL-kth4pHQ330JzbHkMIN1-",
        copies: ["1mpZhZkX4hZKj5WjjkMueBTUERv2MQ9zV"],
    },
    {
        title: "SGA-R-1718.00 - Resolution Template",
        keep: "1vJbLwTCaTMTSPhOcjKV_yOhlVS3KX72Q",
        copies: ["1XmwbTOZ9du98uPr19jH6VTbzKfPYwjqf"],
    },
    {
        title: "SGA-R-1718.00 - Resolution Template (w o Guiding Tips)",
        keep: "1ZsVlvtKMPfgfQKdAxzLW2bPk3vvEQkYf",
        copies: ["1tJ_URcWjr5SoKfhx51UkTNWONuSsWYtN"],
    },
    {
        title: "Sspa 2016 - Funding Bill Example",
        keep: "1UbDSZF_NA0mSthMTInvGOJMsbGfCeQSN",
        copies: ["1SInY1RMk1K8PAuKXGe5Q-UeSAdWFYdBD"],
    },
    {
        title: "Event Report Template",
        keep: "1b3GFjAvtVVG87Fq7y_nLTsBMye7j5CgtjvAayvICRsk",
        copies: ["1M1GKVr13LtldZ95SlDK4gn4EtJ5EY743xYXRlhQFSrA"],
    },
    {
        title: "Disability Caucus Transition Document 2023-2024",
        keep: "1AmzQHyHvV7h-Ys_GS1PSoGks32ulkpNNgiDRaTOQpoo",
        copies: ["1qu4ZaJAt8xT4JHN0cRBHIDBREsaosGbjPq6Y5VBINy8"],
    },
    {
        title: "Honor and Professional Society Senator",
        keep: "1QyOO2a9isxCoR5iYJkkoPiOCQlVxqkDN",
        copies: ["1w-OlSD62lUqDRCuU-YQZlfa8cJF8qVlP"],
    },
    {
        title: "Copy of Action Items Amendment 2026",
        keep: "1rKZiXaRrakg0v1W2Q0EM07NWVgHYmniH91hYg0Z8694",
        copies: ["1TvkGscJxbXF41UgbK0VcmfVBgI2N2vURhXggcZJ6he4"],
    },
    {
        title: "RegistrationSubmissions Final with Notes",
        keep: "1H-6dlx__E0G1GvETK-Sf9swoWYURdUaz",
        copies: ["1SpJ-5bUKpgeYhLKb0RuiSM6sKX4a81G8"],
    },
];
