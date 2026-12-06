import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession, useLogout, SESSION_QUERY_KEY } from "@/queries/useAuth";
import { setOnSessionExpired } from "@/lib/api";
import { hasPermission, type Permission } from "@/lib/permissions";

export type UserRole = "user" | "admin";
/** "owner" for account holders; a role name (manager/staff/…) for team members. */
export type TeamRole = string;

export interface User {
  id: string;
  email: string | null;
  phone: string | null;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  role: UserRole;
  teamRole: TeamRole;
  parentUserId: string | null;
  /** Effective seller-panel permissions for the acting user (owners get all). */
  permissions: Permission[];
  isVerified: boolean;
  onboardingComplete: boolean;
  hasPassword: boolean;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (user: User) => void;
  logout: () => Promise<void>;
  /** True when the acting user is the account owner (not a team member). */
  isOwner: boolean;
  /** Permission check for the acting user. Owners always pass. */
  can: (permission: Permission) => boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { data: user = null, isLoading, isError, isFetching } = useSession();

  // Treat "retrying after error" the same as initial loading so ProtectedRoute
  // shows a loader instead of redirecting to login during transient server outages.
  const loading = isLoading || (isError && isFetching);
  const logoutMutation = useLogout();

  // When the refresh token fails mid-session, invalidate the query so TanStack
  // retries getSession (which re-attempts /refresh). Only truly expired tokens
  // will result in null after retries are exhausted — transient failures recover.
  useEffect(() => {
    setOnSessionExpired(() => {
      queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
    });
    return () => setOnSessionExpired(null);
  }, [queryClient]);

  const login = useCallback(
    (u: User) => queryClient.setQueryData(SESSION_QUERY_KEY, u),
    [queryClient],
  );

  const logout = useCallback(
    async () => { await logoutMutation.mutateAsync(); },
    [logoutMutation],
  );

  const isOwner = !user?.parentUserId;
  const can = useCallback(
    (permission: Permission) => isOwner || hasPermission(user?.permissions, permission),
    [isOwner, user?.permissions],
  );

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, isOwner, can }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
