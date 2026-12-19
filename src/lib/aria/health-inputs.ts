// FIX-HONESTY-1 — whether the quick business-health grade has anything to grade.
// Every check in /api/aria/business-health-quick subtracts from 100, so with no inputs the grade was
// a perfect "A" by default. No inputs → no grade.
export function hasHealthInputs(c: {
  products: number; customers: number; salesThisWeek: number; salesLastWeek: number;
  unansweredReviews: number; expiringStaff: number;
}): boolean {
  return c.products > 0 || c.customers > 0 || c.salesThisWeek > 0 || c.salesLastWeek > 0
    || c.unansweredReviews > 0 || c.expiringStaff > 0
}
