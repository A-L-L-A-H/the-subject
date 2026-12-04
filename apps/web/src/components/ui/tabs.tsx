import { cn } from "~/lib/utils";
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cva, type VariantProps } from "class-variance-authority";

const tabsListVariants = cva(
  "inline-flex items-center justify-center rounded-md bg-muted p-1 text-muted-foreground",
  {
    variants: {
      variant: {
        default: "h-10",
        inline: "gap-1 bg-transparent p-0",
        vertical: "flex-col w-10",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

const tabsTriggerVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-sm transition-all focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default:
          "data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:ring-[3px] px-3 py-1.5 text-sm font-medium",
        section:
          "gap-2 px-4 py-3 text-sm font-medium data-[state=active]:bg-card/80 dark:data-[state=active]:bg-muted/80 data-[state=active]:shadow-sm data-[state=active]:border-b-2 data-[state=active]:border-primary hover:bg-card/50 dark:hover:bg-muted/50",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

const tabsContentVariants = cva(
  "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
  {
    variants: {
      variant: {
        default: "",
        animated: "duration-200",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Tabs({
  children,
  defaultValue,
  value,
  onValueChange,
  orientation = "horizontal",
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      defaultValue={defaultValue}
      value={value}
      onValueChange={onValueChange}
      orientation={orientation}
      className={cn(className)}
      data-slot="tabs"
      {...props}
    >
      {children}
    </TabsPrimitive.Root>
  );
}

function TabsList({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & VariantProps<typeof tabsListVariants>) {
  return <TabsPrimitive.List className={cn(tabsListVariants({ variant, className }))} {...props} />;
}

function TabsTrigger({
  className,
  disabled,
  value,
  variant = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Tab> & VariantProps<typeof tabsTriggerVariants>) {
  return (
    <TabsPrimitive.Tab
      value={value}
      disabled={disabled}
      className={cn(tabsTriggerVariants({ variant, className }))}
      {...props}
    />
  );
}

function TabsContent({
  className,
  value,
  keepMounted,
  variant = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Panel> & VariantProps<typeof tabsContentVariants>) {
  return (
    <TabsPrimitive.Panel
      value={value}
      keepMounted={keepMounted}
      className={cn(tabsContentVariants({ variant, className }))}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
