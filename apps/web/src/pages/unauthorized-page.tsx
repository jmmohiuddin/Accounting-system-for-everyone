import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button.js';

export function UnauthorizedPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
      <h1 className="text-2xl font-semibold text-foreground">Not authorized</h1>
      <p className="text-sm text-muted-foreground">
        Your session doesn't have access to this. Try signing in again.
      </p>
      <Button asChild>
        <Link to="/login">Back to sign in</Link>
      </Button>
    </div>
  );
}
