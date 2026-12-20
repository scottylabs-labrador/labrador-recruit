import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/authClient";

export function SignOutButton({ onSuccess }: { onSuccess?: () => void }) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        signOut();
        onSuccess?.();
      }}
      className="mt-3 w-full"
    >
      Sign Out
    </Button>
  );
}
