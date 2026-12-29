export function sourceLabel(source: string): string {
  if (source === 'claude') return 'Claude'
  if (source === 'chatgpt') return 'ChatGPT'
  if (source === 'memory') return 'Memory'
  return source
}

export function sourceColor(source: string): string {
  if (source === 'claude') return 'bg-primary/10 aria-pressed:bg-primary/10 hover:bg-primary/10 text-primary hover:text-primary border-primary/30'
  if (source === 'chatgpt') return 'bg-success/10 aria-pressed:bg-success/10 hover:bg-success/10 text-success hover:text-success border-success/30'
  if (source === 'memory') return 'bg-warning/10 aria-pressed:bg-warning/10 hover:bg-warning/10 text-warning hover:text-warning border-warning/30'
  return 'bg-muted text-muted-foreground border-border'
}
