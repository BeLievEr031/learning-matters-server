CREATE TABLE "lesson_reads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"taught_material_id" uuid NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"first_read_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_read_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "lesson_reads" ADD CONSTRAINT "lesson_reads_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_reads" ADD CONSTRAINT "lesson_reads_taught_material_id_taught_materials_id_fk" FOREIGN KEY ("taught_material_id") REFERENCES "public"."taught_materials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lesson_reads_student_material_unique_idx" ON "lesson_reads" USING btree ("student_id","taught_material_id");--> statement-breakpoint
CREATE INDEX "lesson_reads_student_last_read_idx" ON "lesson_reads" USING btree ("student_id","last_read_at");