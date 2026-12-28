import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { resolveProjectAccess } from '@/lib/security';
import { prisma } from '@/lib/prisma';
import { Workspace } from './workspace';
import './commercial.css';

interface Props {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}

export default async function ProjectLayout({ children, params }: Props) {
  const { id: projectId } = await params;
  
  // 1. Trata falta de sessão e falta de permissão como estados esperados, sem tela técnica.
  const access = await resolveProjectAccess(projectId);
  if (!access.granted) {
    redirect(access.reason === 'UNAUTHENTICATED' ? '/' : '/acesso-negado?reason=project');
  }
  const { user } = access;

  // 2. Busca os detalhes do projeto atual
  const currentProject = await prisma.project.findUnique({
    where: { id: projectId },
    select: { name: true },
  });

  if (!currentProject) {
    notFound();
  }

  // 3. Busca todos os projetos acessíveis pelo usuário para o Workspace Switcher
  let accessibleProjects = [];
  if (user.role === 'SUPERADMIN') {
    accessibleProjects = await prisma.project.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
  } else {
    accessibleProjects = await prisma.project.findMany({
      where: {
        memberships: {
          some: { userId: user.id },
        },
      },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
  }

  return (
    <Workspace
      key={projectId}
      projectId={projectId}
      projectName={currentProject.name}
      projects={accessibleProjects}
      user={{ name:user.name || 'Membro', email:user.email, admin:user.role==='SUPERADMIN' }}
    >
      {children}
    </Workspace>
  );
}
