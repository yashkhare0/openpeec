import * as React from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type TooltipTextProps = Omit<
  React.HTMLAttributes<HTMLElement>,
  "children" | "content"
> & {
  children: React.ReactNode;
  content: React.ReactNode;
  contentClassName?: string;
  side?: React.ComponentProps<typeof TooltipContent>["side"];
  align?: React.ComponentProps<typeof TooltipContent>["align"];
  asChild?: boolean;
};

export function TooltipText({
  children,
  content,
  className,
  contentClassName,
  side = "bottom",
  align = "start",
  asChild = false,
  ...triggerProps
}: TooltipTextProps) {
  const triggerClassName = cn(
    "cursor-help rounded-sm underline decoration-muted-foreground/70 decoration-dotted underline-offset-4 transition-colors hover:decoration-foreground focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none",
    className
  );

  const trigger =
    asChild && React.isValidElement<{ className?: string }>(children) ? (
      React.cloneElement(children, {
        ...triggerProps,
        className: cn(children.props.className, triggerClassName),
      })
    ) : (
      <span tabIndex={0} className={triggerClassName} {...triggerProps}>
        {children}
      </span>
    );

  return (
    <Tooltip>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      <TooltipContent
        side={side}
        align={align}
        className={cn("max-w-72", contentClassName)}
      >
        {content}
      </TooltipContent>
    </Tooltip>
  );
}
