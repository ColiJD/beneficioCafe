"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Card, Statistic, Spin } from "antd";
import { WalletOutlined } from "@ant-design/icons";

export default function CajaChicaBalanceWidget({ collapsed }) {
  const [balance, setBalance] = useState(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  // Una sola consulta ligera: la ruta de saldo ya aplica la regla de la pantalla (saldos iniciales del día + entradas - salidas, sin anulados).
  const fetchBalance = async () => {
    try {
      const res = await fetch("/api/caja-chica/saldo");
      if (res.ok) setBalance((await res.json()).saldo);
    } catch (error) {
      console.error("Error fetching balance:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBalance();

    const handleUpdate = () => fetchBalance();

    // Escuchar el evento personalizado dispatcheado desde la página principal
    window.addEventListener("caja-chica-updated", handleUpdate);

    return () => {
      window.removeEventListener("caja-chica-updated", handleUpdate);
    };
  }, []);

  if (collapsed) {
    return (
      <div
        onClick={() => router.push("/private/caja-chica")}
        style={{
          cursor: "pointer",
          textAlign: "center",
          padding: "10px 0",
          color: "#fff",
        }}
        title="Caja Chica"
      >
        <WalletOutlined style={{ fontSize: "20px", color: "#E8C98B" }} />
      </div>
    );
  }

  return (
    <div style={{ padding: "0 16px 16px 16px" }}>
      <Card
        size="small"
        hoverable
        onClick={() => router.push("/private/caja-chica")}
        style={{
          background: "rgba(255, 255, 255, 0.1)",
          border: "1px solid rgba(255, 255, 255, 0.2)",
          cursor: "pointer",
        }}
      >
        {loading ? (
          <div style={{ textAlign: "center" }}>
            <Spin size="small" />
          </div>
        ) : (
          <Statistic
            title={
              <span
                style={{ color: "rgba(255,255,255,0.85)", fontSize: "12px" }}
              >
                Caja Chica (Hoy)
              </span>
            }
            value={balance ?? "—"}
            precision={2}
            valueStyle={{
              color: "#E8C98B",
              fontSize: "18px",
              fontWeight: "bold",
            }}
            prefix={<WalletOutlined />}
            suffix={balance === null ? "" : "L."}
          />
        )}
      </Card>
    </div>
  );
}
