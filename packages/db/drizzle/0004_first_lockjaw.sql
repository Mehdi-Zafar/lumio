CREATE TYPE "public"."recording_status" AS ENUM('starting', 'recording', 'processing', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "public"."recurrence" AS ENUM('none', 'daily', 'weekdays', 'weekly', 'biweekly', 'monthly');--> statement-breakpoint
CREATE TABLE "meeting_session" (
	"id" text PRIMARY KEY NOT NULL,
	"meeting_id" text NOT NULL,
	"room_sid" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "personal_room" (
	"user_id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recording" (
	"id" text PRIMARY KEY NOT NULL,
	"meeting_id" text NOT NULL,
	"session_id" text NOT NULL,
	"egress_id" text,
	"status" "recording_status" DEFAULT 'starting' NOT NULL,
	"started_by_id" text,
	"storage_key" text NOT NULL,
	"size_bytes" bigint,
	"duration_ms" integer,
	"started_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "session_attendee" (
	"session_id" text NOT NULL,
	"user_id" text NOT NULL,
	"display_name" text NOT NULL,
	"is_guest" boolean DEFAULT false NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	CONSTRAINT "session_attendee_session_id_user_id_pk" PRIMARY KEY("session_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "transcript_segment" (
	"id" text PRIMARY KEY NOT NULL,
	"session_id" text NOT NULL,
	"user_id" text,
	"speaker_name" text NOT NULL,
	"text" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
DROP INDEX "meeting_code_idx";--> statement-breakpoint
ALTER TABLE "meeting" ADD COLUMN "scheduled_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "meeting" ADD COLUMN "duration_minutes" integer;--> statement-breakpoint
ALTER TABLE "meeting" ADD COLUMN "recurrence" "recurrence";--> statement-breakpoint
ALTER TABLE "meeting" ADD COLUMN "time_zone" text;--> statement-breakpoint
ALTER TABLE "meeting" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "meeting_session" ADD CONSTRAINT "meeting_session_meeting_id_meeting_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meeting"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_room" ADD CONSTRAINT "personal_room_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording" ADD CONSTRAINT "recording_meeting_id_meeting_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meeting"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording" ADD CONSTRAINT "recording_session_id_meeting_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."meeting_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording" ADD CONSTRAINT "recording_started_by_id_user_id_fk" FOREIGN KEY ("started_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_attendee" ADD CONSTRAINT "session_attendee_session_id_meeting_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."meeting_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_attendee" ADD CONSTRAINT "session_attendee_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcript_segment" ADD CONSTRAINT "transcript_segment_session_id_meeting_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."meeting_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcript_segment" ADD CONSTRAINT "transcript_segment_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "session_room_sid_idx" ON "meeting_session" USING btree ("room_sid");--> statement-breakpoint
CREATE INDEX "session_meeting_idx" ON "meeting_session" USING btree ("meeting_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "personal_room_code_idx" ON "personal_room" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "recording_egress_idx" ON "recording" USING btree ("egress_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recording_active_idx" ON "recording" USING btree ("meeting_id") WHERE "recording"."status" in ('starting', 'recording');--> statement-breakpoint
CREATE INDEX "recording_session_idx" ON "recording" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "attendee_user_idx" ON "session_attendee" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "transcript_session_idx" ON "transcript_segment" USING btree ("session_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "meeting_personal_code_idx" ON "meeting" USING btree ("code") WHERE "meeting"."kind" = 'personal' and "meeting"."status" <> 'ended';--> statement-breakpoint
CREATE INDEX "meeting_code_lookup_idx" ON "meeting" USING btree ("code","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "meeting_code_idx" ON "meeting" USING btree ("code") WHERE "meeting"."kind" <> 'personal';