import Link from "next/link";
import { pageMetadata } from "@/lib/seo";
import MeetingWorkspace from "./MeetingWorkspace";

export const metadata = pageMetadata({
    title: "Open a meeting",
    description: "Read and edit minutes, prose and the source transcript from a meeting file.",
    path: "/documents/meeting",
    noIndex: true,
});

export default function MeetingPage() {
    return <div className="meetingPage">
        <Link href="/documents">← Documents</Link>
        <h1>Meeting reader</h1>
        <MeetingWorkspace />
    </div>;
}
