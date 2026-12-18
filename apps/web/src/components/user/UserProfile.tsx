import { User } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useSession } from "@/lib/authClient";

import { SignInButton } from "./SignInButton";
import { SignOutButton } from "./SignOutButton";

export function UserProfile() {
  const { data: auth } = useSession();
  const user = auth?.user;

  const [open, setOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close the dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  if (!user) {
    return <SignInButton />;
  }

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setOpen((open) => !open)}
        className="rounded-full p-2 bg-accent text-primary hover:bg-border transition-colors"
        aria-label="User menu"
        aria-expanded={open}
      >
        <User className="size-5" aria-hidden />
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-48 overflow-hidden rounded-lg border border-white/20 bg-slate-950 py-2 shadow-xl">
          <div className="px-4 py-3">
            <p className="truncate text-sm font-medium text-white">{user.name}</p>
            <p className="mt-0.5 truncate text-sm text-slate-300">{user.email}</p>
            <SignOutButton onSuccess={() => setOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
