// Generated types live in ./generated.ts: `pnpm --filter @myargus/db gen` rewrites it
// (supabase gen types --project-id project-ref --schema stockade,edms,plans).

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type PlanStepKind = 'predone' | 'user'
export type PlanStepBadge = 'wsl' | 'win' | 'server' | 'generic'

// Hand-written in `supabase gen types` shape from
// supabase/migrations/20261008000000_plans_schema.sql until the first gen run.
export interface PlansSchema {
  Tables: {
    plans: {
      Row: {
        id: string
        user_id: string
        slug: string
        title: string
        subtitle: string | null
        session_id: string | null
        created_at: string
        updated_at: string
      }
      Insert: {
        id?: string
        user_id: string
        slug: string
        title: string
        subtitle?: string | null
        session_id?: string | null
        created_at?: string
        updated_at?: string
      }
      Update: {
        id?: string
        user_id?: string
        slug?: string
        title?: string
        subtitle?: string | null
        session_id?: string | null
        created_at?: string
        updated_at?: string
      }
      Relationships: []
    }
    plan_steps: {
      Row: {
        id: string
        plan_id: string
        position: number
        kind: PlanStepKind
        title: string
        badge: PlanStepBadge | null
        check_label: string | null
        content: string | null
        done_note: string | null
        completed_at: string | null
        created_at: string
        updated_at: string
      }
      Insert: {
        id?: string
        plan_id: string
        position: number
        kind?: PlanStepKind
        title: string
        badge?: PlanStepBadge | null
        check_label?: string | null
        content?: string | null
        done_note?: string | null
        completed_at?: string | null
        created_at?: string
        updated_at?: string
      }
      Update: {
        id?: string
        plan_id?: string
        position?: number
        kind?: PlanStepKind
        title?: string
        badge?: PlanStepBadge | null
        check_label?: string | null
        content?: string | null
        done_note?: string | null
        completed_at?: string | null
        created_at?: string
        updated_at?: string
      }
      Relationships: [
        {
          foreignKeyName: 'plan_steps_plan_id_fkey'
          columns: ['plan_id']
          isOneToOne: false
          referencedRelation: 'plans'
          referencedColumns: ['id']
        },
      ]
    }
  }
  Views: Record<string, never>
  Functions: Record<string, never>
  Enums: Record<string, never>
  CompositeTypes: Record<string, never>
}

// Placeholder — replace with generated.ts exports after first gen run
export interface Database {
  stockade: { Tables: Record<string, never>; Views: Record<string, never> }
  edms: { Tables: Record<string, never>; Views: Record<string, never> }
  plans: PlansSchema
}
