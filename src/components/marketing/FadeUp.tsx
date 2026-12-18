'use client'
import { motion, useInView } from 'framer-motion'
import { useRef } from 'react'
import { springs, tierOffset, tierTransition, useMotionTier } from '@/lib/motion'

export function FadeUp({
  children,
  delay = 0,
  y = 28,
  className,
}: {
  children: React.ReactNode
  delay?: number
  y?: number
  className?: string
}) {
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, amount: 0.15 })
  const tier = useMotionTier()
  const travel = tierOffset(tier, y)

  return (
    <motion.div
      ref={ref}
      className={className}
      initial={{ opacity: 0, y: travel }}
      animate={inView ? { opacity: 1, y: 0 } : { opacity: 0, y: travel }}
      transition={tierTransition(tier, { ...springs.smooth, delay })}
    >
      {children}
    </motion.div>
  )
}
