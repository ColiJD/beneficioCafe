"use client";
import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeftOutlined, MenuFoldOutlined, MenuUnfoldOutlined } from "@ant-design/icons";
import { menuItem } from "@/lib/menu";
import usePermisos from "@/components/usePermisos";
import useEmpresa from "@/components/useEmpresa";
import { puedeEnRuta } from "@/lib/modulos";
import { Layout, Menu, Button, theme, Grid, Drawer, Tooltip } from "antd";
import "@/style/menu.css";
import ProtectedPage from "@/components/ProtectedPage";
import SessionTimeout from "./SessionTime";
import CajaChicaBalanceWidget from "@/components/caja-chica/CajaChicaBalanceWidget";
const { Sider, Content } = Layout;
const { useBreakpoint } = Grid;

export default function DashboardLayout({ children }) {
  const screens = useBreakpoint();
  const router = useRouter();
  const pathname = usePathname();
  // En el inicio no hay a dónde volver; sin historial (enlace directo) se va al inicio.
  const volver = () => (window.history.length > 1 ? router.back() : router.push("/private"));
  const [zona, setZona] = useState(null); // ref como estado: ProtectedPage monta el contenido tarde y el efecto debe repetirse
  const [flechaTop, setFlechaTop] = useState(null);
  const acc = usePermisos();
  const { nombre } = useEmpresa();
  const [mounted, setMounted] = useState(false); // 🔹 Para evitar SSR mobile flash
  const [collapsed, setCollapsed] = useState(false); // desktop
  const [drawerVisible, setDrawerVisible] = useState(false); // mobile

  const {
    token: { colorBgLayout },
  } = theme.useToken();

  // Coloca la flecha a la altura del título; las pantallas lo dibujan tarde (permisos, datos), por eso se observa el DOM.
  useEffect(() => {
    if (!zona || pathname === "/private") { setFlechaTop(null); return; }
    let titulo = null;
    const ubicar = () => {
      const h = zona.querySelector("h1, h2, h3");
      if (h !== titulo) {
        if (titulo?.isConnected) titulo.style.paddingLeft = titulo.dataset.pl ?? "";
        titulo = h;
        if (h) { h.dataset.pl = h.style.paddingLeft; h.style.paddingLeft = "44px"; }
      }
      // false = la pantalla no tiene título: la flecha va en su propia fila para no tapar nada
      setFlechaTop(h ? Math.round(h.getBoundingClientRect().top - zona.getBoundingClientRect().top + (h.getBoundingClientRect().height - 32) / 2) : false);
    };
    ubicar();
    const obs = new MutationObserver(ubicar);
    obs.observe(zona, { childList: true, subtree: true });
    // El título puede moverse sin que cambie el DOM (carga de fuentes, tarjetas que se llenan): también se mide al cambiar el tamaño.
    const tam = new ResizeObserver(ubicar);
    tam.observe(zona);
    return () => { obs.disconnect(); tam.disconnect(); if (titulo?.isConnected) titulo.style.paddingLeft = titulo.dataset.pl ?? ""; };
  }, [pathname, zona]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted && screens.md) setCollapsed(false);
  }, [mounted, screens.md]);

  // 🔹 Generar items del menú
  const generateMenuItems = (items) =>
    items.map((item) => {
      if (item.children) {
        return {
          key: item.key,
          icon: item.icon,
          label: item.label,
          children: item.children.map((sub) => ({
            key: sub.key,
            label: <Link href={sub.route}>{sub.label}</Link>,
            onClick: () => mounted && !screens.md && setDrawerVisible(false),
          })),
        };
      }

      return {
        key: item.key,
        icon: item.icon,
        label: item.route ? (
          <Link href={item.route}>{item.label}</Link>
        ) : (
          item.label
        ),
        onClick: item.onClick
          ? item.onClick
          : () => mounted && !screens.md && setDrawerVisible(false),
      };
    });

  // 🔹 Ocultar entradas sin permiso (grupos que quedan vacíos también)
  const menuFiltrado = menuItem
    .map((i) =>
      i.children
        ? { ...i, children: i.children.filter((c) => puedeEnRuta(acc, c.route)) }
        : i,
    )
    .filter((i) => !i.children || i.children.length)
    .filter((i) => !i.route || i.key === "logout" || puedeEnRuta(acc, i.route));

  const menu = (
    <Menu
      theme="dark"
      mode="inline"
      defaultSelectedKeys={["inicio"]}
      items={generateMenuItems(menuFiltrado)}
      style={{ height: "100%", borderRight: 0 }}
    />
  );

  if (!mounted) return null; // 🔹 No renderizamos nada hasta cliente

  const isMobile = !screens.md;

  return (
    <ProtectedPage
      allowedRoles={["ADMIN", "GERENCIA", "COLABORADORES", "AUDITORES"]}
    >
      <SessionTimeout warnBeforeSeconds={60} />
      <Layout style={{ minHeight: "100vh" }}>
        {/* 🔹 Desktop Sider */}
        {!isMobile && (
          <Sider
            trigger={null}
            collapsible
            collapsed={collapsed}
            theme="dark"
            width={250}
            style={{ height: "100vh", overflowY: "auto", flexShrink: 0 }}
            className="scroll-hidden"
          >
            <div
              style={{
                display: "grid",
                gridAutoFlow: collapsed ? "row" : "column",
                justifyItems: "center",
                alignItems: "center",
                gap: collapsed ? 4 : 8,
                color: "#fff",
                margin: "16px 0",
                padding: "0 12px",
                transition: "all 0.2s",
              }}
            >
              <h1
                style={{
                  fontSize: collapsed ? 14 : 18,
                  fontWeight: 700,
                  textAlign: "center",
                  margin: 0,
                  whiteSpace: "wrap",
                  transition: "all 0.2s",
                }}
              >
                {nombre}
              </h1>

              <Button
                type="text"
                icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                onClick={() => setCollapsed(!collapsed)}
                style={{
                  fontSize: collapsed ? 14 : 16,
                  width: collapsed ? "28px" : "32px",
                  height: collapsed ? "28px" : "32px",
                  color: "#fff",
                  padding: 0,
                  transition: "all 0.2s",
                }}
              />
            </div>

            <CajaChicaBalanceWidget collapsed={collapsed} />

            {menu}
          </Sider>
        )}

        {/* 🔹 Mobile Drawer */}
        {isMobile && (
          <Drawer
            open={drawerVisible}
            onClose={() => setDrawerVisible(false)}
            placement="left"
            closable={false}
            styles={{ body: { padding: 0, height: "100%" } }}
            width={250}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "12px 16px",
                background: "#33200F",
              }}
            >
              <h1
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  margin: 0,
                  color: "#fff",
                }}
              >
                {nombre}
              </h1>
              <Button
                type="text"
                onClick={() => setDrawerVisible(false)}
                style={{
                  fontSize: 50,
                  color: "#fff",
                  padding: 0,
                  lineHeight: 1,
                }}
              ></Button>
            </div>
            <div
              style={{
                alignItems: "center",

                background: "#33200F",
              }}
            >
              <CajaChicaBalanceWidget collapsed={false} />
            </div>
            {menu}
          </Drawer>
        )}

        {/* 🔹 Contenido principal */}
        <Layout style={{ flex: 1, overflowY: "auto", maxHeight: "100vh" }}>
          <Content
            style={{
              height: "100vh",
              overflowY: "auto",
              padding: isMobile ? 12 : 24,
              background: colorBgLayout, // fondo neutro: las tarjetas blancas se distinguen sin marcos extra
            }}
            className="scroll-hidden"
          >
            {isMobile && (
              <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
                <Button type="primary" onClick={() => setDrawerVisible(true)}>
                  <MenuUnfoldOutlined /> Menú
                </Button>
                {pathname !== "/private" && <Button icon={<ArrowLeftOutlined />} onClick={volver}>Volver</Button>}
              </div>
            )}

            {/* Escritorio: la flecha va en la fila del título (el primer h1/h2 de la pantalla); solo el título se corre, el resto no. */}
            <div ref={setZona} style={{ position: "relative" }}>
              {!isMobile && pathname !== "/private" && flechaTop != null && (
                <Tooltip title="Volver" placement="bottom">
                  <Button shape="circle" icon={<ArrowLeftOutlined />} onClick={volver}
                    style={flechaTop === false ? { marginBottom: 12 } : { position: "absolute", left: 0, top: flechaTop, zIndex: 5, width: 32, height: 32, minWidth: 32, padding: 0 }} />
                </Tooltip>
              )}
              {children}
            </div>
          </Content>
        </Layout>
      </Layout>
    </ProtectedPage>
  );
}
