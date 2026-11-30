import type { ReactNode } from 'react';
import type { MetaFunction } from 'react-router';
import { shellFromMatches, socialMeta } from '../seo';
import './legal.css';

export function legalMeta(path: '/privacy' | '/terms', title: string, description: string): MetaFunction {
  return ({ matches }) => {
    const { publicBaseUrl } = shellFromMatches(matches);
    return socialMeta({
      title: `${title} | Mova Beauty`,
      description,
      canonical: publicBaseUrl + path,
      base: publicBaseUrl,
    });
  };
}

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mova-site__container mova-legal" aria-labelledby="mova-legal-title">
      <header className="mova-legal__header">
        <h1 id="mova-legal-title">{title}</h1>
        <p>Effective <time dateTime="2026-11-30">November 30, 2026</time></p>
      </header>
      {children}
    </article>
  );
}
