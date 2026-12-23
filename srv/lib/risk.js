// US-09: employee risk score from open audit findings. Pure function, so the weights are visible and testable.
export const POINTS = { INFO: 1, WARN: 3, BLOCK: 10 }

/** violations: [{ severity, status }]; waived findings do not count against the employee. */
export function riskScore(violations) {
  const counted = violations.filter(v => v.status !== 'WAIVED')
  const points = counted.reduce((s, v) => s + (POINTS[v.severity] ?? 0), 0)
  const score = Math.min(100, points * 4)
  return { violations: counted.length, score, level: score >= 50 ? 'HIGH' : score >= 20 ? 'MEDIUM' : 'LOW' }
}
