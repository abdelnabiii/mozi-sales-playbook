import { queryOne } from '@/lib/db';
import type { CoachingPlan } from './CoachingFields';

export const PLAN_SELECT = `select p.id, p.rep_id, r.name as rep_name, m.name as manager_name, p.start_date::text as start_date, p.end_date::text as end_date,
       p.window_day, p.window_days, p.missed, p.required, p.actual_last_week, p.behaviour, p.evidence, p.targets, p.commitments, p.check_ins,
       p.outcome, p.extended_to::text as extended_to
  from coaching_plans p join users r on r.id = p.rep_id left join users m on m.id = p.manager_id`;

export const getPlan = (id: number) => queryOne<CoachingPlan & { rep_manager_id: number | null }>(`${PLAN_SELECT.replace('p.outcome,', 'r.manager_id as rep_manager_id, p.outcome,')} where p.id = $1`, [id]);

export const OUTCOME_LABELS: Record<string, string> = { met: 'Targets met', extended: 'Extended', not_met: 'Targets not met' };
