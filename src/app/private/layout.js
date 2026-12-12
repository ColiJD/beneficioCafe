"use client";
import DashboardLayout from "@/components/MenuAnt";
import RegistroVisitas from "@/components/RegistroVisitas";
import EvitaDobleEnvio from "@/components/EvitaDobleEnvio";

export default function PrivateLayout({ children }) {
  return <DashboardLayout>
      <RegistroVisitas />
      <EvitaDobleEnvio />
      {children}
    </DashboardLayout>;
}
