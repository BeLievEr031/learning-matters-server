CREATE TYPE "public"."lab_practical_status" AS ENUM('draft', 'published', 'archived');--> statement-breakpoint
CREATE TABLE "lab_practical_grades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"practical_id" uuid NOT NULL,
	"grade_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lab_practicals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"lab_subject" text NOT NULL,
	"schema_version" integer NOT NULL,
	"definition" jsonb NOT NULL,
	"status" "lab_practical_status" DEFAULT 'published' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "lab_practical_grades" ADD CONSTRAINT "lab_practical_grades_practical_id_lab_practicals_id_fk" FOREIGN KEY ("practical_id") REFERENCES "public"."lab_practicals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_practical_grades" ADD CONSTRAINT "lab_practical_grades_grade_id_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_practical_grades" ADD CONSTRAINT "lab_practical_grades_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_practicals" ADD CONSTRAINT "lab_practicals_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_practicals" ADD CONSTRAINT "lab_practicals_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_practicals" ADD CONSTRAINT "lab_practicals_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_practicals" ADD CONSTRAINT "lab_practicals_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lab_practical_grades_practical_grade_idx" ON "lab_practical_grades" USING btree ("practical_id","grade_id");--> statement-breakpoint
CREATE INDEX "lab_practical_grades_grade_id_idx" ON "lab_practical_grades" USING btree ("grade_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lab_practicals_school_slug_idx" ON "lab_practicals" USING btree ("school_id","slug") WHERE "lab_practicals"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "lab_practicals_school_id_idx" ON "lab_practicals" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "lab_practicals_subject_status_idx" ON "lab_practicals" USING btree ("subject_id","status");--> statement-breakpoint
CREATE INDEX "lab_practicals_created_at_id_idx" ON "lab_practicals" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "lab_practicals_deleted_at_idx" ON "lab_practicals" USING btree ("deleted_at");