// 设置 › 飞书: the binding and the connection, 重新绑定 in a dialog, and 重新连接 after an error.

import { MessageSquare, QrCode, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { call, useApp } from "../store";
import { FeishuSetup } from "./FeishuSetup";
import { canReconnect, channelErrorLabel } from "./labels";
import { Modal } from "./Modal";
import { ReconnectButton } from "./ReconnectButton";
import { Badge, Button, Group, IconTile, Row, Section } from "./ui";

export function FeishuSection() {
  const channel = useApp((s) => s.status?.channel);
  const [binding, setBinding] = useState(false);
  if (channel === undefined) return null;
  const error = channel.error !== undefined && channel.error !== "" ? channel.error : undefined;
  return (
    <Section title="飞书 · 可选">
      <Group>
        <Row
          icon={
            <IconTile tone={channel.bound ? "blue" : "gray"}>
              <MessageSquare size={15} strokeWidth={1.75} />
            </IconTile>
          }
          title={channel.bound ? "已绑定飞书机器人" : "在飞书接收消息"}
          description={
            channel.bound
              ? channel.appId !== undefined
                ? `应用 ${channel.appId}`
                : "飞书机器人已就绪"
              : "扫码后可在手机上对话和审批。任务仍在运行 AgentNoi 的机器上执行。"
          }
          trailing={
            <Button
              variant={channel.bound ? "secondary" : "primary"}
              onClick={() => setBinding(true)}
            >
              <QrCode size={13} />
              {channel.bound ? "重新绑定" : "扫码绑定"}
            </Button>
          }
        />
        {channel.bound && (
          <Row
            icon={
              <IconTile tone={channel.connected ? "green" : error !== undefined ? "red" : "amber"}>
                {error !== undefined ? (
                  <TriangleAlert size={15} strokeWidth={1.75} />
                ) : (
                  <span className="h-2 w-2 rounded-full bg-current" />
                )}
              </IconTile>
            }
            title="连接"
            description={
              error !== undefined ? (
                <span className="selectable text-danger-text">{channelErrorLabel(error)}</span>
              ) : channel.connected ? (
                "正在接收飞书消息"
              ) : (
                "正在连接…"
              )
            }
            trailing={
              canReconnect(channel) ? (
                <ReconnectButton />
              ) : (
                <Badge tone={channel.connected ? "green" : "amber"}>
                  {channel.connected ? "已连接" : "未连接"}
                </Badge>
              )
            }
          />
        )}
        {channel.bound && (
          <Row
            title="解除本机绑定"
            description="停止向飞书发送消息，正在执行的任务继续。"
            trailing={
              <Button variant="secondary" onClick={() => void call((h) => h.disconnectFeishu())}>
                解除绑定
              </Button>
            }
          />
        )}
      </Group>
      {binding && (
        <Modal
          title={channel.bound ? "重新绑定飞书" : "绑定飞书"}
          description="用飞书扫码，将机器人连接到这台电脑。"
          onClose={() => setBinding(false)}
        >
          <FeishuSetup autoStart />
        </Modal>
      )}
    </Section>
  );
}
