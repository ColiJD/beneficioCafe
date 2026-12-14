"use client";
import DashboardLayout from "@/components/MenuAnt";
import EvitaDobleEnvio from "@/components/EvitaDobleEnvio";

export default function PrivateLayout({ children }) {
  return <DashboardLayout>
      <EvitaDobleEnvio />
      {children}
    </DashboardLayout>;
}
