'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Firestore,
  collection,
  addDoc,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';

export interface ExternalBankItem {
  id: string;
  name: string;
  country: string;
  value: string;
  label: string;
  isCustom?: boolean;
  createdAt?: any;
  createdBy?: string;
}

export const DEFAULT_EXTERNAL_BANKS: ExternalBankItem[] = [
  // EE.UU.
  { id: 'default-bofa', name: 'Bank of America', country: 'EE.UU.', value: 'Bank of America', label: 'Bank of America (EE.UU.)' },
  { id: 'default-chase', name: 'Chase Bank', country: 'EE.UU.', value: 'Chase Bank', label: 'Chase Bank (EE.UU.)' },
  { id: 'default-wells', name: 'Wells Fargo', country: 'EE.UU.', value: 'Wells Fargo', label: 'Wells Fargo (EE.UU.)' },
  { id: 'default-citi', name: 'Citibank', country: 'EE.UU.', value: 'Citibank', label: 'Citibank (EE.UU.)' },

  // Venezuela
  { id: 'default-banesco-ve', name: 'Banesco Banco Universal', country: 'Venezuela', value: 'Banesco Banco Universal', label: 'Banesco Banco Universal (Venezuela)' },

  // Costa Rica
  { id: 'default-bncr', name: 'Banco Nacional de Costa Rica', country: 'Costa Rica', value: 'Banco Nacional de Costa Rica', label: 'Banco Nacional de Costa Rica (Costa Rica)' },
  { id: 'default-bcr', name: 'Banco de Costa Rica', country: 'Costa Rica', value: 'Banco de Costa Rica', label: 'Banco de Costa Rica (Costa Rica)' },
  { id: 'default-lafise-cr', name: 'Banco Lafise', country: 'Costa Rica', value: 'Banco Lafise', label: 'Banco Lafise (Costa Rica)' },
  { id: 'default-promerica-cr', name: 'Banco Promerica de Costa Rica S.A.', country: 'Costa Rica', value: 'Banco Promerica de Costa Rica S.A.', label: 'Banco Promerica de Costa Rica S.A. (Costa Rica)' },

  // Colombia
  { id: 'default-bancolombia', name: 'Bancolombia', country: 'Colombia', value: 'Bancolombia', label: 'Bancolombia (Colombia)' },
  { id: 'default-davivienda', name: 'Davivienda', country: 'Colombia', value: 'Davivienda', label: 'Davivienda (Colombia)' },
  { id: 'default-bogota', name: 'Banco de Bogotá', country: 'Colombia', value: 'Banco de Bogotá', label: 'Banco de Bogotá (Colombia)' },
  { id: 'default-bbva-co', name: 'BBVA', country: 'Colombia', value: 'BBVA Colombia', label: 'BBVA (Colombia)' },

  // México
  { id: 'default-bbva-mx', name: 'BBVA', country: 'México', value: 'BBVA México', label: 'BBVA (México)' },
  { id: 'default-banorte', name: 'Banorte', country: 'México', value: 'Banorte', label: 'Banorte (México)' },
  { id: 'default-santander-mx', name: 'Santander', country: 'México', value: 'Santander México', label: 'Santander (México)' },
  { id: 'default-citibanamex', name: 'Citibanamex', country: 'México', value: 'Citibanamex', label: 'Citibanamex (México)' },
  { id: 'default-azteca', name: 'Banco Azteca', country: 'México', value: 'Banco Azteca', label: 'Banco Azteca (México)' },

  // España
  { id: 'default-santander-es', name: 'Banco Santander', country: 'España', value: 'Banco Santander (España)', label: 'Banco Santander (España)' },
  { id: 'default-sabadell-es', name: 'Banco Sabadell', country: 'España', value: 'Banco Sabadell', label: 'Banco Sabadell (España)' },
  { id: 'default-bbva-es', name: 'BBVA', country: 'España', value: 'BBVA España', label: 'BBVA (España)' },

  // Chile
  { id: 'default-santander-cl', name: 'Banco Santander de Chile', country: 'Chile', value: 'Banco Santander de Chile', label: 'Banco Santander de Chile (Chile)' },
  { id: 'default-chile', name: 'Banco de Chile', country: 'Chile', value: 'Banco de Chile', label: 'Banco de Chile (Chile)' },

  // Brasil
  { id: 'default-do-brasil', name: 'Banco do Brasil', country: 'Brasil', value: 'Banco do Brasil', label: 'Banco do Brasil (Brasil)' },
  { id: 'default-caixa-br', name: 'Caixa Econômica Federal', country: 'Brasil', value: 'Caixa Econômica Federal', label: 'Caixa Econômica Federal (Brasil)' },

  // Perú
  { id: 'default-bcp-pe', name: 'Banco de Crédito del Perú', country: 'Perú', value: 'Banco de Crédito del Perú', label: 'BCP (Perú)' },

  // Global
  { id: 'default-hsbc', name: 'HSBC', country: 'Global', value: 'HSBC', label: 'HSBC (Global)' },
];

export function isBankAdminRole(role?: string | null): boolean {
  if (!role) return false;
  const normalized = role.toLowerCase();
  return normalized === 'admin' || normalized === 'superadmin' || normalized === 'super_admin' || normalized === 'coordinator';
}

export function useExternalBanks(db: Firestore | null) {
  const [customBanks, setCustomBanks] = useState<ExternalBankItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }

    const q = query(collection(db, 'external_banks'), orderBy('country', 'asc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const usedValues = new Set(DEFAULT_EXTERNAL_BANKS.map((b) => b.value.toLowerCase()));
        const fetched: ExternalBankItem[] = [];

        snapshot.docs.forEach((docSnap) => {
          const data = docSnap.data();
          const name = (data.name || '').trim();
          const country = (data.country || 'Internacional').trim();
          if (!name) return;

          // Skip exact duplicates of default banks (same name + country)
          const exactDefault = DEFAULT_EXTERNAL_BANKS.some(
            (d) => d.name.toLowerCase() === name.toLowerCase() && d.country.toLowerCase() === country.toLowerCase()
          );
          if (exactDefault) return;

          let candidateValue = name;
          if (usedValues.has(candidateValue.toLowerCase())) {
            candidateValue = `${name} (${country})`;
          }
          if (usedValues.has(candidateValue.toLowerCase())) {
            candidateValue = `${name} (${country}) [${docSnap.id.slice(0, 4)}]`;
          }
          usedValues.add(candidateValue.toLowerCase());

          fetched.push({
            id: docSnap.id,
            name,
            country,
            value: candidateValue,
            label: `${name} (${country})`,
            isCustom: true,
            createdAt: data.createdAt,
            createdBy: data.createdBy,
          });
        });

        setCustomBanks(fetched);
        setLoading(false);
      },
      () => {
        // Graceful fallback to default banks if Firestore rules are not deployed yet
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [db]);

  const allBanks = useMemo(() => {
    return [...DEFAULT_EXTERNAL_BANKS, ...customBanks];
  }, [customBanks]);

  const banksByCountry = useMemo(() => {
    const groups: Record<string, ExternalBankItem[]> = {};
    for (const bank of allBanks) {
      if (!groups[bank.country]) {
        groups[bank.country] = [];
      }
      groups[bank.country].push(bank);
    }
    return groups;
  }, [allBanks]);

  return {
    allBanks,
    customBanks,
    banksByCountry,
    loading,
  };
}

export async function addCustomExternalBank(
  db: Firestore,
  params: { name: string; country: string; createdBy?: string }
) {
  const cleanName = params.name.trim();
  const cleanCountry = params.country.trim() || 'Internacional';

  if (!cleanName) {
    throw new Error('El nombre del banco es obligatorio.');
  }

  return addDoc(collection(db, 'external_banks'), {
    name: cleanName,
    country: cleanCountry,
    createdBy: params.createdBy || 'admin',
    createdAt: serverTimestamp(),
  });
}

export async function removeCustomExternalBank(db: Firestore, bankId: string) {
  return deleteDoc(doc(db, 'external_banks', bankId));
}
