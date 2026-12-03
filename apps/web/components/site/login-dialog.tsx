"use client";

import { useEffect, useState } from "react";
import { Mark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { LoginForm } from "./login-form";

const START = { title: "Log in to waba.cloud", sub: "" };

/** The header's Log in button. Opens sign-in over the page; signed-in visitors get "Open console". */
export function LoginButton() {
  const [signedIn, setSignedIn] = useState(false);
  const [open, setOpen] = useState(false);
  const [head, setHead] = useState(START);

  useEffect(() => {
    fetch("/login/state.json", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((s) => setSignedIn(Boolean(s.signed_in)))
      .catch(() => {});
  }, []);

  if (signedIn)
    return (
      <Button variant="outline" size="sm" asChild>
        <a href="/app">Open console</a>
      </Button>
    );

  return (
    <Dialog open={open} onOpenChange={(o) => (setOpen(o), o || setHead(START))}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Log in
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader className="items-start gap-3">
          <Mark className="size-9" />
          <DialogTitle className="text-xl">{head.title}</DialogTitle>
          <DialogDescription>{head.sub || "Use your work email. New here? This sets up your workspace."}</DialogDescription>
        </DialogHeader>
        {open && <LoginForm onTitle={setHead} />}
        <p className="border-t pt-4 text-xs leading-relaxed text-muted-foreground">Working with an AI agent? Ask it to open the console for you. It can sign you in with a link.</p>
      </DialogContent>
    </Dialog>
  );
}
