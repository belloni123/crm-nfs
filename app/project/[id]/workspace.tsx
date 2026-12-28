'use client';
import { WhatsAppIcon } from '@/components/whatsapp-icon';

import React, { useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Columns3,
  Users,
  ListChecks,
  Settings,
  Shield,
  LogOut,
  CircleHelp,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
} from 'lucide-react';
import { ProjectSwitcher } from './project-switcher';
import { ThemeToggle } from '@/components/theme-toggle';

export function Workspace({
  projectId,
  projectName,
  projects,
  user,
  children,
}: {
  projectId: string;
  projectName: string;
  projects: { id: string; name: string }[];
  user: { name: string; email: string; admin: boolean };
  children: React.ReactNode;
}) {
  const path = usePathname();
  const [compact, setCompact] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const root = '/project/' + projectId;
  const links = [
    [root, 'Dashboard', LayoutDashboard],
    [root + '/kanban', 'Kanban', Columns3],
    [root + '/leads', 'Leads', Users],
    [root + '/tasks', 'Tarefas', ListChecks],
    [root + '/inbox', 'Inbox WhatsApp', WhatsAppIcon],
    [root + '/settings', 'Configurações', Settings],
    [root + '/help', 'Central de ajuda', CircleHelp],
    ['/admin', 'Superadmin', Shield],
  ] as const;
  const toggle = () => setCompact((v) => !v);
  const close = () => drawer.current?.close();
  function menu(mobile: boolean) {
    const mini = !mobile && compact;
    return (
      <>
        <div className="nf-brand">
          {!mini && (
            <Link href="/project" onClick={close}>
              <Image unoptimized width={105} height={33} src="/logo.svg" alt="No Front Scale" />
            </Link>
          )}
          <button
            className="nf-ghost"
            aria-label={mobile ? 'Fechar menu' : mini ? 'Expandir menu' : 'Recolher menu'}
            onClick={mobile ? close : toggle}
          >
            {mobile ? <X size={20} /> : mini ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={18} />}
          </button>
        </div>
        {!mini && (
          <ProjectSwitcher
            currentProjectId={projectId}
            currentProjectName={projectName}
            projects={projects}
          />
        )}
        <nav className="nf-nav" aria-label="Navegação do projeto" onClick={close}>
          {links.map(([href, label, Icon]) =>
            href === '/admin' && !user.admin ? null : (
              <Link
                key={href}
                href={href}
                aria-label={label}
                title={label}
                aria-current={path === href ? 'page' : undefined}
              >
                <Icon size={18} strokeWidth={1.7} />
                {!mini && label}
              </Link>
            ),
          )}
        </nav>
        <div className="nf-user">
          {!mini && (
            <>
              <b>{user.name.slice(0, 2).toUpperCase()}</b>
              <div>
                <strong>{user.name}</strong>
                <span>{user.email}</span>
              </div>
            </>
          )}
          <ThemeToggle />
        </div>
        <Link className="nf-logout" aria-label="Sair do CRM" href="/api/auth/signout">
          <LogOut size={16} />
          {!mini && 'Sair do CRM'}
        </Link>
      </>
    );
  }
  return (
    <div className="nf-workspace">
      <aside className={'nf-sidebar ' + (compact ? 'compact' : '')}>{menu(false)}</aside>
      <div className="nf-mobilebar">
        <button className="nf-ghost" aria-label="Abrir menu" onClick={() => drawer.current?.showModal()}>
          <Menu size={21} />
        </button>
        <span>{projectName}</span>
        <ThemeToggle />
      </div>
      <dialog
        ref={drawer}
        className="nf-drawer"
        aria-label="Menu do projeto"
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="nf-sidebar">{menu(true)}</div>
      </dialog>
      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto relative">{children}</main>
    </div>
  );
}
