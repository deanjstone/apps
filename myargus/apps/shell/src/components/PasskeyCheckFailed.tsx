import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface PasskeyCheckFailedProps {
  onRetry: () => void
  onSignOut: () => void
}

export default function PasskeyCheckFailed({ onRetry, onSignOut }: PasskeyCheckFailedProps) {
  return (
    <div className="min-h-app flex items-center justify-center bg-background">
      <div className="w-full max-w-sm space-y-8 px-6">
        <div className="text-center">
          <h1 className="text-3xl font-bold text-foreground tracking-tight">myargus</h1>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Couldn’t check your passkeys</CardTitle>
            <CardDescription>
              Check your connection and try again, or sign out of this device and sign in again.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-3">
            <Button size="lg" onClick={onRetry} className="w-full">
              Try again
            </Button>
            <Button size="lg" variant="outline" onClick={onSignOut} className="w-full">
              Sign out
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
