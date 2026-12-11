import Image from "next/image";
import Link from "next/link";

import { OFFICIAL_SGA_URL } from "@/lib/site-contact";

import { getSessionString } from "../utils";
import MainNav from "./MainNav";
import styles from "./Header.module.css";

export default function Header() {
  return (
    <header className={styles.header} data-site-header="">
      <div className={styles.inner}>
        <Link className={styles.identity} href="/" aria-label="Unofficial SGA Archive home">
          {/* The site's own mark, never the SGA's seal: see lib/seo.ts. */}
          <Image
            src="/logo.png"
            alt=""
            width={52}
            height={52}
            draggable={false}
            className={styles.logo}
            priority
          />
          <span className={styles.wordmark}>
            <span>SGA Archive</span>
            <small>Unofficial · {getSessionString()} Session</small>
          </span>
        </Link>

        <p className={styles.notice}>
          This website is not official. Visit the official site{" "}
          <a href={OFFICIAL_SGA_URL} target="_blank" rel="noopener noreferrer" aria-label="Official SGA site (opens in a new tab)">here <span aria-hidden="true">&#8599;&#xFE0E;</span></a>.
        </p>

        <MainNav />
      </div>
    </header>
  );
}
