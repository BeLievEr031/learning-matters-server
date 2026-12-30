CREATE TABLE "lab_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"practical_id" uuid NOT NULL,
	"client_attempt_id" uuid NOT NULL,
	"score" integer NOT NULL,
	"completed" boolean NOT NULL,
	"completed_steps" integer NOT NULL,
	"total_steps" integer NOT NULL,
	"mistakes" integer NOT NULL,
	"hints_used" integer NOT NULL,
	"duration_sec" integer NOT NULL,
	"summary" jsonb,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lab_attempts" ADD CONSTRAINT "lab_attempts_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_attempts" ADD CONSTRAINT "lab_attempts_practical_id_lab_practicals_id_fk" FOREIGN KEY ("practical_id") REFERENCES "public"."lab_practicals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lab_attempts_student_client_unique_idx" ON "lab_attempts" USING btree ("student_id","client_attempt_id");--> statement-breakpoint
CREATE INDEX "lab_attempts_student_practical_idx" ON "lab_attempts" USING btree ("student_id","practical_id");