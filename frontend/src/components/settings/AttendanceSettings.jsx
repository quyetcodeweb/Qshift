import { useEffect, useState } from "react";
import { MapPinIcon } from "@heroicons/react/24/outline";
import api from "../../services/api";
import { Field, SectionSkeleton, SettingsSection, Toggle } from "./SettingsSection";
import { getErrorMessage, inputClassName, notify, primaryButtonClassName, secondaryButtonClassName } from "./settingsUtils";

function normalize(settings = {}) {
  const toText = (value) => (value === null || value === undefined ? "" : String(value));
  return {
    require_gps: Boolean(settings.require_gps),
    workplace_latitude: toText(settings.workplace_latitude),
    workplace_longitude: toText(settings.workplace_longitude),
    allowed_radius_meters: String(settings.allowed_radius_meters || 300),
  };
}

export default function AttendanceSettings() {
  const [form, setForm] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/attendance/settings")
      .then(({ data }) => {
        if (!cancelled) setForm(normalize(data?.settings));
      })
      .catch((error) => {
        if (!cancelled) setLoadError(getErrorMessage(error, "Không thể tải thiết lập chấm công."));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const updateField = (field) => (event) =>
    setForm((current) => ({ ...current, [field]: event.target.value }));

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      notify("warning", "Không hỗ trợ định vị", "Trình duyệt này không hỗ trợ lấy vị trí hiện tại.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setForm((current) => ({
          ...current,
          workplace_latitude: coords.latitude.toFixed(6),
          workplace_longitude: coords.longitude.toFixed(6),
        }));
        setLocating(false);
      },
      () => {
        notify("error", "Không lấy được vị trí", "Hãy cho phép truy cập vị trí rồi thử lại.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const save = async (event) => {
    event.preventDefault();
    const radius = Number(form.allowed_radius_meters);
    if (!Number.isFinite(radius) || radius < 20 || radius > 5000) {
      notify("warning", "Bán kính không hợp lệ", "Bán kính cho phép từ 20m đến 5000m.");
      return;
    }
    if (form.require_gps && (!form.workplace_latitude || !form.workplace_longitude)) {
      notify("warning", "Thiếu tọa độ", "Nhập vĩ độ và kinh độ nơi làm việc khi bật xác minh GPS.");
      return;
    }

    try {
      setSaving(true);
      const { data } = await api.put("/attendance/settings", {
        ...form,
        allowed_radius_meters: radius,
      });
      setForm(normalize(data?.settings));
      notify("success", "Đã lưu thiết lập", data?.message || "Thiết lập chấm công đã được cập nhật.");
    } catch (error) {
      notify("error", "Không thể lưu thiết lập", getErrorMessage(error, "Vui lòng thử lại."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save}>
      <SettingsSection
        title="Chấm công"
        description="Giới hạn vị trí check-in/check-out để đảm bảo nhân viên chấm công tại nơi làm việc."
        footer={
          form && (
            <button type="submit" disabled={saving} className={primaryButtonClassName}>
              {saving ? "Đang lưu" : "Lưu thiết lập"}
            </button>
          )
        }
      >
        {loadError ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadError}</p>
        ) : !form ? (
          <SectionSkeleton />
        ) : (
          <div className="flex flex-col gap-6">
            <Toggle
              id="attendance-require-gps"
              label="Bắt buộc xác minh GPS"
              description="Nhân viên chỉ chấm công được khi ở trong bán kính cho phép quanh nơi làm việc."
              checked={form.require_gps}
              onChange={(value) => setForm((current) => ({ ...current, require_gps: value }))}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Vĩ độ">
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.workplace_latitude}
                  onChange={updateField("workplace_latitude")}
                  placeholder="10.762622"
                  className={inputClassName}
                />
              </Field>
              <Field label="Kinh độ">
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.workplace_longitude}
                  onChange={updateField("workplace_longitude")}
                  placeholder="106.660172"
                  className={inputClassName}
                />
              </Field>
              <Field label="Bán kính cho phép (mét)" hint="Từ 20m đến 5000m.">
                <input
                  type="number"
                  min={20}
                  max={5000}
                  step={10}
                  value={form.allowed_radius_meters}
                  onChange={updateField("allowed_radius_meters")}
                  className={inputClassName}
                />
              </Field>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={useCurrentLocation}
                  disabled={locating}
                  className={`${secondaryButtonClassName} w-full`}
                >
                  <MapPinIcon className="h-4 w-4" aria-hidden="true" />
                  {locating ? "Đang lấy vị trí" : "Dùng vị trí hiện tại"}
                </button>
              </div>
            </div>
          </div>
        )}
      </SettingsSection>
    </form>
  );
}
