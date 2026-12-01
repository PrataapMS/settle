import { useCurrentDecision } from '@/features/decisions/use-current-decision'

/** The live decision panel; filled in by the panel tasks. */
export function DecisionPanel() {
  const decision = useCurrentDecision()

  return (
    <section
      aria-label="Decision panel"
      className="h-full min-h-0 overflow-auto bg-panel p-(--pad)"
    >
      {decision ? (
        <p className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
          Decision state v{decision.state.v}
        </p>
      ) : (
        <p className="py-16 text-center text-muted-foreground">
          The decision panel fills in after your first message.
        </p>
      )}
    </section>
  )
}
