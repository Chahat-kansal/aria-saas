export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60
/** TEAM-3 — a course drafted from the owner's own notes. Saved as a draft: no staff member sees it until the owner publishes it. Owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { writeCourse } from '@/lib/staff/staff-writer'
import { teamGate } from '@/lib/staff/team-actor'

const no = (error: string, status = 400) => NextResponse.json({ error }, { status })
async function _POST(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, z.object({ title: z.string().trim().min(2).max(120), notes: z.string().trim().min(40, 'Write a little more, at least a few sentences.').max(8000) }))
  if ('error' in parsed) return parsed.error
  const bid = g.actor.businessId, { title, notes } = parsed.data, d = await writeCourse(bid, title, notes)
  if (!d) return no('Aria could not draft that just now. Nothing was saved. Try again, or write the course yourself.', 503)
  const course = await supabaseAdmin.from('training_courses').insert({ business_id: bid, title, description: 'Drafted by Aria from your notes. Check it, then publish.', tier: 'skill', role_tags: [], is_mandatory: false, pass_mark: 80, est_minutes: null, expires_months: null, status: 'draft', created_by: g.actor.userId }).select('id').single()
  if (course.error) return no(course.error.message, 500)
  const course_id = (course.data as { id: string }).id, half = (what: string) => no(`The draft course was started but its ${what} could not be saved. Open it under Drafts to finish or archive it.`, 500)
  const lesson = await supabaseAdmin.from('training_lessons').insert({ course_id, business_id: bid, sort_order: 0, type: 'text', title, content: d.lesson }).select('id').single()
  if (lesson.error) return half('lesson')
  if (d.quiz.length) {
    const quiz = await supabaseAdmin.from('training_lessons').insert({ course_id, business_id: bid, sort_order: 1, type: 'quiz', title: 'Quick check' }).select('id').single()
    if (quiz.error) return half('quiz')
    const ids = ['a', 'b', 'c', 'd'], { error } = await supabaseAdmin.from('training_quiz_questions').insert(d.quiz.map((q, i) => ({ lesson_id: (quiz.data as { id: string }).id, business_id: bid, sort_order: i, question: q.question, options: q.options.map((text, n) => ({ id: ids[n], text })), correct: ids[q.correct], points: 1 })))
    if (error) return half('quiz questions')
  }
  return NextResponse.json({ ok: true, course_id, quiz_questions: d.quiz.length, dropped: d.dropped }, { status: 201 })
}
export const POST = withErrorCapture('training/draft-from-notes', _POST)
