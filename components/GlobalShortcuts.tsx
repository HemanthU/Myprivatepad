"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function GlobalShortcuts() {
  const router = useRouter();

  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "/") {
        e.preventDefault();
        const pwd = window.prompt("Enter Admin Password:");
        if (pwd) {
          try {
            const res = await fetch("/api/admin/auth", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              cache: "no-store",
              body: JSON.stringify({ password: pwd })
            });
            
            if (res.ok) {
              sessionStorage.setItem("adminAuth", "true");
              window.location.href = "/admin";
            } else {
              alert("Incorrect password.");
            }
          } catch (e) {
            alert("Auth error.");
          }
        }
      }
    };
    
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [router]);

  return null;
}
