"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense, useState, type ReactNode } from "react";
import { AuthProvider } from "@/components/auth/auth-provider";
import { ClickRippleListener } from "@/components/layout/click-fx";
import { RouteProgressBar } from "@/components/layout/route-progress";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { ApiError } from "@/lib/api/error";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 45_000,
            gcTime: 5 * 60_000,
            refetchOnWindowFocus: false,
            retry: (failureCount, error) => {
              if (error instanceof ApiError && !error.isRetryable) {
                return false;
              }
              return failureCount < 1;
            },
          },
        },
      }),
  );

  return (
    <ThemeProvider>
      <Suspense fallback={null}>
        <RouteProgressBar />
      </Suspense>
      <ClickRippleListener />
      <QueryClientProvider client={queryClient}>
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
