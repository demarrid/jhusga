ALTER TABLE "ModerationAction"
    ADD COLUMN "publicText" TEXT,
    ADD COLUMN "publicCategory" TEXT,
    ADD COLUMN "reviewRanges" JSONB,
    ADD CONSTRAINT "ModerationAction_redaction_check" CHECK (
        ("publicText" IS NULL AND "publicCategory" IS NULL) OR
        ("action" = 'redact' AND "publicText" IS NOT NULL AND "publicCategory" IS NOT NULL)
    );

CREATE UNIQUE INDEX "ModerationAction_active_copy"
    ON "ModerationAction" ("targetType", "targetId") WHERE "publicText" IS NOT NULL;
