import { useState } from "react";
import { LoaderCircle, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function RetryButton({
  label,
  description,
  onRetry,
}: {
  label: string;
  description?: string;
  onRetry: () => void | Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const retry = async () => {
    setPending(true);
    try {
      await onRetry();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Couldn’t queue the retry."
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      aria-label={description}
      title={description}
      onClick={() => void retry()}
    >
      {pending ? <LoaderCircle className="animate-spin" /> : <RotateCcw />}
      {pending ? "Queuing…" : label}
    </Button>
  );
}
