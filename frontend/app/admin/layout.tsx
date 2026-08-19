// frontend/app/admin/layout.tsx
// Isola o /admin do layout global (sem sidebar do RMM)
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}