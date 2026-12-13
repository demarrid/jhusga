import Image from "next/image";

import { getSessionString } from "../utils";
import ScrollTopLink from "./ScrollTopLink";
import styles from "./Footer.module.css";

export default function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.topline}>
        <ScrollTopLink className={styles.identity} href="/">
          <Image src="/logo.png" alt="" width={58} height={58} />
          <span>
            Unofficial archive of the
            <strong>Student Government Association</strong>
            {getSessionString()} session
          </span>
        </ScrollTopLink>

        <nav className={styles.navigation} aria-label="Footer navigation">
          {/* As in the header: the listing and the forum render on request,
              so they load only when a reader opens them. */}
          <ScrollTopLink href="/about">About</ScrollTopLink>
          <ScrollTopLink href="/documents" prefetch={false}>Documents</ScrollTopLink>
          <ScrollTopLink href="/contact">Contact</ScrollTopLink>
          <ScrollTopLink href="/attendance">Attendance</ScrollTopLink>
          <ScrollTopLink href="/discussion" prefetch={false}>Discussion</ScrollTopLink>
          <ScrollTopLink href="/history">History</ScrollTopLink>
        </nav>
      </div>

      {/* GitHub Link */}

      <div className={styles.links}>
        <a
          href="https://github.com/demarrid/jhusga"
          target="_blank"
          className={styles.githubLink}
          rel="noopener noreferrer"
          aria-label="GitHub"
          style={{ display: "inline-flex" }}
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 16 16"
            fill="currentColor"
            aria-hidden="true"
            style={{ display: "block" }}
          >
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38
              0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52
              -.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2
              -3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.22 2.2.82a7.42
              7.42 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56
              .82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.19
              0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/>
          </svg>
        </a>
      </div>
 

      {/* Johns Hopkins asks independent student publications to say this in
          a prominent place; the footer is on every page. */}
      <p className={styles.disclaimer}>
        sgaarchives.org is an independent student publication. It is not run, reviewed,
        approved or endorsed by the Student Government Association or Johns Hopkins
        University, and it does not express the policies, positions or opinions of
        either. Its operators are solely responsible for its content.
      </p>

      <div className={styles.finePrint}>
        <p>
          Student representation, legislation, and public records.{" "}
          <a href="https://fun.sgaarchives.org">Bored?</a>
        </p>
        <nav className={styles.legal} aria-label="Site information">
          <ScrollTopLink href="/privacy">Privacy</ScrollTopLink>
          <ScrollTopLink href="/terms">Terms</ScrollTopLink>
          <ScrollTopLink href="/terms#corrections">Corrections and removal</ScrollTopLink>
        </nav>
      </div>
    </footer>
  );
}
