'use client'
import FoodSafety from '@/components/food/FoodSafety'
/** M33 — the checks, under a person's own login. Opens with no signal once it has been opened before (public/staff-sw.js keeps staff pages). */
export default function StaffFoodPage() { return <FoodSafety light /> }
