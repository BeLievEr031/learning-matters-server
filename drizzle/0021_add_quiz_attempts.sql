CREATE TABLE "quiz_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"taught_material_id" uuid NOT NULL,
	"client_attempt_id" uuid NOT NULL,
	"answers" jsonb NOT NULL,
	"results" jsonb NOT NULL,
	"score" double precision NOT NULL,
	"max_score" double precision NOT NULL,
	"correct_count" integer NOT NULL,
	"question_count" integer NOT NULL,
	"duration_sec" integer,
	"started_at" timestamp with time zone,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_taught_material_id_taught_materials_id_fk" FOREIGN KEY ("taught_material_id") REFERENCES "public"."taught_materials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "quiz_attempts_student_client_unique_idx" ON "quiz_attempts" USING btree ("student_id","client_attempt_id");--> statement-breakpoint
CREATE INDEX "quiz_attempts_student_material_idx" ON "quiz_attempts" USING btree ("student_id","taught_material_id");--> statement-breakpoint
CREATE INDEX "quiz_attempts_student_submitted_idx" ON "quiz_attempts" USING btree ("student_id","submitted_at");