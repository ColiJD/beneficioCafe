import { useState, useEffect } from "react";
import {
  Drawer,
  Form,
  Input,
  InputNumber,
  Button,
  Descriptions,
  Spin,
  Typography,
} from "antd";

const { Text } = Typography;

export const DetalleDrawer = ({
  visible,
  onClose,
  detalle,
  loading = false,
  onFinish,
  isDesktop = true,
  campos = [], // [{ label, key, editable, type, rules, render }]
}) => {
  const [form] = Form.useForm();
  const [editValues, setEditValues] = useState({});

  useEffect(() => {
    if (detalle) {
      // Inicializa los valores del formulario; lo que el registro no trae queda vacío (no arrastra el anterior)
      const initialValues = campos.reduce((acc, campo) => {
        acc[campo.key] = detalle[campo.key] ?? undefined;
        return acc;
      }, {});
      form.resetFields();
      form.setFieldsValue(initialValues);
      setEditValues(initialValues);
    }
    // solo al cambiar de registro: `campos` se recrea en cada render y borraría lo que se va digitando
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detalle, form]);

  const handleChange = (key, value) => {
    setEditValues((prev) => ({ ...prev, [key]: value }));
    form.setFieldValue(key, value);
  };

  return (
    <Drawer
      title={`Actualizar Registro #${detalle?.detalleID ?? ""}`}
      width={isDesktop ? 600 : 350}
      onClose={onClose}
      open={visible}
      forceRender
      footer={null}
    >
      {!detalle && !loading ? (
        <Text type="secondary">Seleccione un registro para editar</Text>
      ) : loading ? (
        <Spin tip="Cargando Registro..." />
      ) : (
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) => onFinish({ ...detalle, ...values })}
        >
          <Descriptions column={1} bordered>
            {campos.map((campo) => (
              <Descriptions.Item key={campo.key} label={campo.label}>
                {campo.editable ? (
                  <Form.Item
                    name={campo.key}
                    rules={campo.rules || []}
                    style={{ marginBottom: 0 }}
                  >
                    {campo.type === "number" ? (
                      <InputNumber
                        style={{ width: "100%" }}
                        min={campo.min ?? 1}
                        step={campo.step ?? 1}
                        value={editValues[campo.key]}
                        onChange={(value) => handleChange(campo.key, value)}
                      />
                    ) : (
                      <Input.TextArea
                        rows={campo.rows || 3}
                        placeholder={campo.placeholder || ""}
                        value={editValues[campo.key]}
                        onChange={(e) =>
                          handleChange(campo.key, e.target.value)
                        }
                      />
                    )}
                  </Form.Item>
                ) : campo.render ? (
                  // render recibe detalle y los valores editados para recalculos
                  campo.render(detalle, editValues)
                ) : (
                  detalle[campo.key]
                )}
              </Descriptions.Item>
            ))}
          </Descriptions>

          <Button
            type="primary"
            htmlType="submit"
            style={{ marginTop: 20, width: "100%" }}
          >
            Guardar Cambios
          </Button>
        </Form>
      )}
    </Drawer>
  );
};
