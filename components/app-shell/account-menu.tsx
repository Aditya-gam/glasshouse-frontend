"use client";

import { useClerk, useUser } from "@clerk/nextjs";
import Link from "next/link";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import type { IconName } from "@/lib/icons";

import "./app-shell.css";

const ITEMS: { icon: IconName; label: string; href: string }[] = [
  { icon: "user", label: "Account & data rights", href: "/account" },
  { icon: "link", label: "Connected accounts", href: "/account#connected" },
  { icon: "download", label: "Export my data", href: "/account#export" },
];

/** Account menu — built on the accessible DropdownMenu (menu roles, keyboard, Esc,
 *  focus management come for free). Items link into Account & data rights. Shows who is
 *  signed in; the demo has nobody signed in and says so. */
export function AccountMenu() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const email = user?.primaryEmailAddress?.emailAddress;
  const name = user?.fullName ?? email;

  const endSession = async () => {
    try {
      await signOut({ redirectUrl: "/" });
    } catch {
      toast.error("We could not sign you out. You are still signed in. Try again.");
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="acct-btn" aria-label="Account menu">
        <Avatar className="size-9">
          <AvatarFallback>
            {name ? name.charAt(0).toUpperCase() : <Icon name="user" size={16} />}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <div className="acct-name">{user ? name : "Not signed in"}</div>
            {email && email !== name && <div className="acct-mail">{email}</div>}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {ITEMS.map((it) => (
          <DropdownMenuItem key={it.href} render={<Link href={it.href} />}>
            <Icon name={it.icon} size={16} /> {it.label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        {user ? (
          <DropdownMenuItem onClick={endSession}>
            <Icon name="log-out" size={16} /> Sign out
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem render={<Link href="/sign-in" />}>
            <Icon name="user" size={16} /> Sign in
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
