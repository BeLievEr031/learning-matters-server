CREATE TABLE "taught_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"topic_id" text NOT NULL,
	"school_id" uuid NOT NULL,
	"grade_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"chapter_id" uuid NOT NULL,
	"taught_material" text NOT NULL,
	"notes" jsonb,
	"quiz" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "taught_materials" ADD CONSTRAINT "taught_materials_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taught_materials" ADD CONSTRAINT "taught_materials_grade_id_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taught_materials" ADD CONSTRAINT "taught_materials_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taught_materials" ADD CONSTRAINT "taught_materials_chapter_id_chapters_id_fk" FOREIGN KEY ("chapter_id") REFERENCES "public"."chapters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taught_materials" ADD CONSTRAINT "taught_materials_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "taught_materials_topic_id_unique_idx" ON "taught_materials" USING btree ("topic_id") WHERE "taught_materials"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "taught_materials_school_id_idx" ON "taught_materials" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "taught_materials_grade_subject_idx" ON "taught_materials" USING btree ("grade_id","subject_id");--> statement-breakpoint
CREATE INDEX "taught_materials_chapter_id_idx" ON "taught_materials" USING btree ("chapter_id");--> statement-breakpoint
CREATE INDEX "taught_materials_deleted_at_idx" ON "taught_materials" USING btree ("deleted_at");