import { useEffect } from "react";
import { Form, Input, InputNumber, Modal, DatePicker, message } from "antd";
import { useCreditRemittance } from "../queries";
import type { CodRemittanceItem } from "../types";
import { formatCurrency } from "@/lib/utils";

interface Props {
  open: boolean;
  onClose: () => void;
  remittance: CodRemittanceItem | null;
}

export default function CreditModal({ open, onClose, remittance }: Props) {
  const [form] = Form.useForm();
  const creditMutation = useCreditRemittance();

  useEffect(() => {
    if (open && remittance) {
      form.setFieldsValue({
        utrNumber: undefined,
        creditDate: undefined,
        amount: Number(remittance.remittableAmount),
        notes: undefined,
      });
    }
  }, [form, open, remittance]);

  function handleSubmit() {
    if (!remittance) return;
    form.validateFields().then((values) => {
      creditMutation.mutate(
        {
          id: remittance.id,
          utrNumber: values.utrNumber,
          creditDate: values.creditDate?.toISOString(),
          amount: values.amount,
          notes: values.notes,
        },
        {
          onSuccess: () => {
            message.success("COD remittance completed successfully");
            form.resetFields();
            onClose();
          },
          onError: (err: any) => {
            message.error(err?.response?.data?.error || "Failed to credit");
          },
        },
      );
    });
  }

  return (
    <Modal
      title="Remit COD to Seller Wallet"
      open={open}
      onCancel={onClose}
      onOk={handleSubmit}
      confirmLoading={creditMutation.isPending}
      okText="Remit to Wallet"
      destroyOnClose
    >
      {remittance && (
        <div className="mb-4 p-3 rounded-lg bg-background-elevated border border-border-light text-sm space-y-1">
          <div>
            <span className="text-muted">Order:</span>{" "}
            <span className="font-medium">{remittance.orderNumber}</span>
          </div>
          <div>
            <span className="text-muted">AWB:</span>{" "}
            <span className="font-medium">{remittance.awbNumber}</span>
          </div>
          <div>
            <span className="text-muted">Calculated Remittable:</span>{" "}
            <span className="font-bold text-emerald-600">
              {formatCurrency(Number(remittance.remittableAmount))}
            </span>
          </div>
        </div>
      )}
      <Form form={form} layout="vertical">
        <Form.Item name="utrNumber" label="UTR Number">
          <Input placeholder="Bank transaction reference" />
        </Form.Item>
        <Form.Item name="creditDate" label="Credit Date">
          <DatePicker className="w-full" />
        </Form.Item>
        <Form.Item
          name="amount"
          label="Final Remittance Amount"
          extra="Change this only when your settlement customization requires an override. The final amount is saved in COD reports and credited to the seller wallet."
          rules={[{ required: true, message: "Enter the final remittance amount" }]}
        >
          <InputNumber className="w-full" min={0.01} precision={2} prefix="₹" />
        </Form.Item>
        <Form.Item name="notes" label="Notes">
          <Input.TextArea rows={2} placeholder="Optional notes" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
