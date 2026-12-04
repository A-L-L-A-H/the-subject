import { cn } from "~/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";

const cardVariants = cva(
  "rounded-xl border border-border bg-background text-foreground shadow-sm",
  {
    variants: {
      variant: {
        default: "",
        warning: "border-warning/50",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

const cardHeaderVariants = cva("flex flex-col space-y-1.5 p-6", {
  variants: {
    variant: {
      default: "",
      compact: "pb-2",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

const cardTitleVariants = cva("font-semibold leading-none tracking-tight", {
  variants: {
    size: {
      default: "text-2xl",
      lg: "text-lg",
      base: "text-base",
    },
  },
  defaultVariants: {
    size: "default",
  },
});

const cardContentVariants = cva("p-6 pt-0", {
  variants: {
    variant: {
      default: "",
      tight: "pt-0",
      spaced: "pt-0 space-y-3",
      full: "p-6",
      empty: "py-12 text-center text-muted-foreground",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

const cardFooterVariants = cva("flex items-center p-6 pt-0", {
  variants: {
    variant: {
      default: "",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

function Card({
  className,
  variant = "default",
  ...props
}: React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof cardVariants>) {
  return <div className={cn(cardVariants({ variant, className }))} data-slot="card" {...props} />;
}

function CardHeader({
  className,
  variant = "default",
  ...props
}: React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof cardHeaderVariants>) {
  return (
    <div
      className={cn(cardHeaderVariants({ variant, className }))}
      data-slot="card-header"
      {...props}
    />
  );
}

function CardTitle({
  className,
  size = "default",
  ...props
}: React.HTMLAttributes<HTMLHeadingElement> & VariantProps<typeof cardTitleVariants>) {
  return (
    <h3 className={cn(cardTitleVariants({ size, className }))} data-slot="card-title" {...props} />
  );
}

function CardContent({
  className,
  variant = "default",
  ...props
}: React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof cardContentVariants>) {
  return (
    <div
      className={cn(cardContentVariants({ variant, className }))}
      data-slot="card-content"
      {...props}
    />
  );
}

function CardFooter({
  className,
  variant = "default",
  ...props
}: React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof cardFooterVariants>) {
  return (
    <div
      className={cn(cardFooterVariants({ variant, className }))}
      data-slot="card-footer"
      {...props}
    />
  );
}

export { Card, CardHeader, CardTitle, CardContent, CardFooter };
