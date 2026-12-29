"use client";

import { useEffect, useRef } from "react";
import AiNotice from "@/app/(components)/AiNotice";
import { mountMeeting } from "./meeting-reader";
import "./meeting-reader.css";

export default function MeetingWorkspace({ documentText }: { documentText?: string }) {
    const host = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!host.current) return;
        return mountMeeting(host.current, documentText ? JSON.parse(documentText) : null);
    }, [documentText]);
    return <div className="meetingWorkspace">
        <div className="meetingDisclosure">
            <AiNotice subject="Prose and minutes drafts" compact />
            <span>Edits are personal. Export a copy or save to a file you control.</span>
        </div>
        <div ref={host} />
    </div>;
}
