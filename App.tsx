import { StatusBar } from "expo-status-bar";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";

type Tab = "dashboard" | "history";

const OPENAI_API_URL = "https://api.openai.com/v1/responses";

type ScanDocType =
  | "passport"
  | "invoice"
  | "receipt"
  | "id_card"
  | "bank_statement"
  | "utility_bill"
  | "contract"
  | "unknown";

type ScanResult = {
  docType: ScanDocType;
  title: string;
  tags: string[];
  languages: string[];
  confidence: number;
  rawText: string;
  formattedOutput: string;
  keyFields: Record<string, string>;
};

type HistoryItem = {
  id: string;
  title: string;
  date: string;
  pages: number;
  docType: ScanDocType;
  tags: string[];
  previewText: string;
};

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>("dashboard");
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([
    {
      id: "seed-1",
      title: "Project Proposal.pdf",
      date: "Mar 28, 2026",
      pages: 4,
      docType: "contract",
      tags: ["proposal", "project", "draft"],
      previewText: "Sample seeded history item.",
    },
    {
      id: "seed-2",
      title: "Passport Copy",
      date: "Mar 22, 2026",
      pages: 1,
      docType: "passport",
      tags: ["identity", "travel", "passport"],
      previewText: "Sample seeded passport preview.",
    },
  ]);

  const tabTitle = useMemo(
    () => (activeTab === "dashboard" ? "Dashboard" : "History"),
    [activeTab]
  );

  const handleSaveToHistory = (result: ScanResult) => {
    const newItem: HistoryItem = {
      id: `${Date.now()}`,
      title: result.title || `Scanned ${result.docType}`,
      date: new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
      pages: 1,
      docType: result.docType,
      tags: result.tags,
      previewText: result.formattedOutput,
    };

    setHistoryItems((prev) => [newItem, ...prev]);
    setActiveTab("history");
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <View style={styles.container}>
        <View style={styles.header}>
          <View>
            <Text style={styles.welcomeText}>DocScan</Text>
            <Text style={styles.headerTitle}>{tabTitle}</Text>
          </View>
          <Pressable style={styles.avatarButton}>
            <Ionicons name="person-outline" size={20} color="#d9e5ff" />
          </Pressable>
        </View>

        <View style={styles.body}>
          {activeTab === "dashboard" ? (
            <DashboardSection onSaveToHistory={handleSaveToHistory} />
          ) : (
            <HistorySection historyItems={historyItems} />
          )}
        </View>

        <View style={styles.bottomTab}>
          <TabButton
            label="Dashboard"
            icon="grid-outline"
            isActive={activeTab === "dashboard"}
            onPress={() => setActiveTab("dashboard")}
          />
          <TabButton
            label="History"
            icon="time-outline"
            isActive={activeTab === "history"}
            onPress={() => setActiveTab("history")}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

type DashboardSectionProps = {
  onSaveToHistory: (result: ScanResult) => void;
};

function DashboardSection({ onSaveToHistory }: DashboardSectionProps) {
  const [selectedImageUri, setSelectedImageUri] = useState<string | null>(null);
  const [selectedFrom, setSelectedFrom] = useState<"camera" | "upload" | null>(
    null
  );
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [isScanning, setIsScanning] = useState(false);

  const handleUpload = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        "Permission required",
        "Please allow gallery permission to upload a document."
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      quality: 1,
    });

    if (!result.canceled && result.assets.length > 0) {
      setSelectedImageUri(result.assets[0].uri);
      setSelectedFrom("upload");
      setScanResult(null);
    }
  };

  const handleOpenCamera = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        "Permission required",
        "Please allow camera permission to scan a document."
      );
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      quality: 1,
    });

    if (!result.canceled && result.assets.length > 0) {
      setSelectedImageUri(result.assets[0].uri);
      setSelectedFrom("camera");
      setScanResult(null);
    }
  };

  const handleScanWithOpenAI = async () => {
    if (!selectedImageUri) {
      Alert.alert("No image selected", "Please upload or capture a document first.");
      return;
    }

    const apiKey = process.env.EXPO_PUBLIC_OPENAI_API_KEY?.trim();
    if (!apiKey) {
      Alert.alert(
        "Missing API key",
        "Set EXPO_PUBLIC_OPENAI_API_KEY in your environment and restart Expo."
      );
      return;
    }

    try {
      setIsScanning(true);
      const base64Image = await FileSystem.readAsStringAsync(selectedImageUri, {
        encoding: "base64",
      });
      const mimeType = getMimeTypeFromUri(selectedImageUri);
      const prompt = buildStructuredPrompt();

      const response = await fetch(OPENAI_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          temperature: 0.1,
          input: [
            {
              role: "user",
              content: [
                { type: "input_text", text: prompt },
                {
                  type: "input_image",
                  image_url: `data:${mimeType};base64,${base64Image}`,
                },
              ],
            },
          ],
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`OpenAI error: ${response.status} ${errorText}`);
      }

      const data = await response.json();
      const outputText = extractOutputText(data);
      const parsed = parseModelJson(outputText);
      const normalized = normalizeScanResult(parsed);
      setScanResult(normalized);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unexpected scan failure.";
      Alert.alert("Scan failed", message);
    } finally {
      setIsScanning(false);
    }
  };

  const handleSaveResult = () => {
    if (!scanResult) {
      Alert.alert("Nothing to save", "Run a scan and preview the result first.");
      return;
    }

    onSaveToHistory(scanResult);
    Alert.alert("Saved", "Scanned document has been added to History.");
    setScanResult(null);
  };

  return (
    <ScrollView
      contentContainerStyle={styles.scrollContainer}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.heroCard}>
        <Text style={styles.heroTitle}>Scan your documents fast</Text>
        <Text style={styles.heroText}>
          Frontend preview for a clean scanner experience with organized records.
        </Text>
        <Pressable style={styles.scanButton} onPress={handleOpenCamera}>
          <Ionicons name="scan-outline" size={18} color="#0f172a" />
          <Text style={styles.scanButtonText}>Open Camera</Text>
        </Pressable>
      </View>

      <View style={styles.statsRow}>
        <DashboardStat title="Scans" value="24" icon="document-text-outline" />
        <DashboardStat title="This Week" value="8" icon="calendar-outline" />
      </View>

      <View style={styles.quickActionsCard}>
        <Text style={styles.cardTitle}>Document Actions</Text>
        <View style={styles.actionsColumn}>
          <QuickAction
            icon="cloud-upload-outline"
            label="Upload Document"
            onPress={handleUpload}
          />
          <QuickAction
            icon="camera-outline"
            label="Capture with Camera"
            onPress={handleOpenCamera}
          />
        </View>
      </View>

      {selectedImageUri ? (
        <View style={styles.previewCard}>
          <Text style={styles.cardTitle}>Latest Preview</Text>
          <Image source={{ uri: selectedImageUri }} style={styles.previewImage} />
          <Text style={styles.previewMeta}>
            Source: {selectedFrom === "camera" ? "Camera" : "Upload"}
          </Text>
          <Pressable
            style={styles.primaryActionButton}
            onPress={handleScanWithOpenAI}
            disabled={isScanning}
          >
            {isScanning ? (
              <ActivityIndicator size="small" color="#0f172a" />
            ) : (
              <>
                <Ionicons name="sparkles-outline" size={18} color="#0f172a" />
                <Text style={styles.primaryActionText}>Scan Text with OpenAI</Text>
              </>
            )}
          </Pressable>
        </View>
      ) : null}

      {scanResult ? (
        <View style={styles.outputCard}>
          <Text style={styles.cardTitle}>Output Preview (Before Save)</Text>
          <Text style={styles.outputHeadline}>
            {scanResult.title} • {scanResult.docType.toUpperCase()}
          </Text>
          <Text style={styles.outputSubText}>
            Confidence: {(scanResult.confidence * 100).toFixed(0)}% • Languages:{" "}
            {scanResult.languages.join(", ")}
          </Text>
          <View style={styles.tagsRow}>
            {scanResult.tags.map((tag) => (
              <View key={tag} style={styles.tagChip}>
                <Text style={styles.tagText}>#{tag}</Text>
              </View>
            ))}
          </View>

          <Text style={styles.outputSectionTitle}>Structured Document</Text>
          <Text style={styles.outputBody}>{scanResult.formattedOutput}</Text>

          <Text style={styles.outputSectionTitle}>Raw OCR Text</Text>
          <Text style={styles.outputBody}>{scanResult.rawText}</Text>

          <Pressable style={styles.primaryActionButton} onPress={handleSaveResult}>
            <Ionicons name="save-outline" size={18} color="#0f172a" />
            <Text style={styles.primaryActionText}>Save to History</Text>
          </Pressable>
        </View>
      ) : null}
    </ScrollView>
  );
}

type HistorySectionProps = {
  historyItems: HistoryItem[];
};

function HistorySection({ historyItems }: HistorySectionProps) {
  return (
    <ScrollView
      contentContainerStyle={styles.scrollContainer}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.sectionDescription}>
        Recent documents you scanned will appear here.
      </Text>

      {historyItems.map((item) => (
        <View key={item.id} style={styles.historyCard}>
          <View style={styles.historyIconWrapper}>
            <Ionicons name="document-outline" size={18} color="#a6c6ff" />
          </View>
          <View style={styles.historyTextWrapper}>
            <Text style={styles.historyTitle}>{item.title}</Text>
            <Text style={styles.historyMeta}>
              {item.date} • {item.pages} page{item.pages > 1 ? "s" : ""}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#6b7280" />
        </View>
      ))}
    </ScrollView>
  );
}

type TabButtonProps = {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  isActive: boolean;
  onPress: () => void;
};

function TabButton({ label, icon, isActive, onPress }: TabButtonProps) {
  return (
    <Pressable
      style={[styles.tabButton, isActive && styles.tabButtonActive]}
      onPress={onPress}
    >
      <Ionicons
        name={icon}
        size={18}
        color={isActive ? "#0f172a" : "#7c8aa8"}
      />
      <Text style={[styles.tabLabel, isActive && styles.tabLabelActive]}>
        {label}
      </Text>
    </Pressable>
  );
}

type DashboardStatProps = {
  title: string;
  value: string;
  icon: keyof typeof Ionicons.glyphMap;
};

function DashboardStat({ title, value, icon }: DashboardStatProps) {
  return (
    <View style={styles.statCard}>
      <Ionicons name={icon} size={18} color="#9ab9ff" />
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statTitle}>{title}</Text>
    </View>
  );
}

type QuickActionProps = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
};

function QuickAction({ icon, label, onPress }: QuickActionProps) {
  return (
    <Pressable style={styles.actionButton} onPress={onPress}>
      <Ionicons name={icon} size={18} color="#bad2ff" />
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  );
}

function getMimeTypeFromUri(uri: string) {
  const lower = uri.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

function buildStructuredPrompt() {
  return `
You are an advanced OCR + document understanding assistant.

Task:
1) Extract ALL text from this document (multilingual support required).
2) Detect document type from: passport, invoice, receipt, id_card, bank_statement, utility_bill, contract, unknown.
3) Detect all languages present.
4) Produce a structured output tailored to the detected type:
   - If passport: include passport_number, surname, given_names, nationality, date_of_birth, sex, place_of_birth, issue_date, expiry_date, issuing_country, mrz if present.
   - For other types: include the most relevant fields.
5) Generate concise tags for search/filtering.

Return STRICT JSON only (no markdown, no backticks) in this exact shape:
{
  "docType": "passport|invoice|receipt|id_card|bank_statement|utility_bill|contract|unknown",
  "title": "string",
  "tags": ["string"],
  "languages": ["string"],
  "confidence": 0.0,
  "rawText": "string",
  "formattedOutput": "string",
  "keyFields": {
    "field_name": "value"
  }
}
`;
}

function extractOutputText(responseJson: any): string {
  if (typeof responseJson?.output_text === "string" && responseJson.output_text) {
    return responseJson.output_text;
  }

  const outputs = responseJson?.output;
  if (!Array.isArray(outputs)) {
    return JSON.stringify(responseJson);
  }

  const chunks: string[] = [];
  for (const item of outputs) {
    if (!Array.isArray(item?.content)) continue;
    for (const part of item.content) {
      if (typeof part?.text === "string") chunks.push(part.text);
    }
  }
  return chunks.join("\n");
}

function parseModelJson(text: string): any {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    return JSON.parse(trimmed);
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
  }

  throw new Error("Model did not return valid JSON.");
}

function normalizeScanResult(input: any): ScanResult {
  const docType = normalizeDocType(input?.docType);
  const languages = Array.isArray(input?.languages)
    ? input.languages.map(String).filter(Boolean)
    : ["unknown"];
  const tags = Array.isArray(input?.tags)
    ? input.tags.map(String).filter(Boolean)
    : [docType];

  const keyFields =
    input?.keyFields && typeof input.keyFields === "object"
      ? (input.keyFields as Record<string, string>)
      : {};

  const rawText = String(input?.rawText ?? "").trim() || "No text extracted.";
  const formattedOutput =
    String(input?.formattedOutput ?? "").trim() ||
    buildFallbackFormattedOutput(docType, keyFields, rawText);

  return {
    docType,
    title: String(input?.title ?? `Scanned ${docType}`).trim(),
    tags,
    languages,
    confidence: clampConfidence(Number(input?.confidence)),
    rawText,
    formattedOutput,
    keyFields,
  };
}

function normalizeDocType(typeValue: unknown): ScanDocType {
  const allowed: ScanDocType[] = [
    "passport",
    "invoice",
    "receipt",
    "id_card",
    "bank_statement",
    "utility_bill",
    "contract",
    "unknown",
  ];
  const normalized = String(typeValue ?? "unknown").toLowerCase() as ScanDocType;
  return allowed.includes(normalized) ? normalized : "unknown";
}

function clampConfidence(value: number) {
  if (Number.isNaN(value)) return 0.5;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function buildFallbackFormattedOutput(
  docType: ScanDocType,
  fields: Record<string, string>,
  rawText: string
) {
  if (docType === "passport") {
    return [
      "PASSPORT DOCUMENT",
      `Passport Number: ${fields.passport_number ?? "N/A"}`,
      `Surname: ${fields.surname ?? "N/A"}`,
      `Given Names: ${fields.given_names ?? "N/A"}`,
      `Nationality: ${fields.nationality ?? "N/A"}`,
      `Date of Birth: ${fields.date_of_birth ?? "N/A"}`,
      `Sex: ${fields.sex ?? "N/A"}`,
      `Issue Date: ${fields.issue_date ?? "N/A"}`,
      `Expiry Date: ${fields.expiry_date ?? "N/A"}`,
      `Issuing Country: ${fields.issuing_country ?? "N/A"}`,
      `MRZ: ${fields.mrz ?? "N/A"}`,
    ].join("\n");
  }

  const keyValues = Object.entries(fields).map(([k, v]) => `${k}: ${v}`);
  return ["DOCUMENT SUMMARY", ...keyValues, "", "Extracted Text:", rawText].join(
    "\n"
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#050b18",
  },
  container: {
    flex: 1,
    backgroundColor: "#050b18",
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  welcomeText: {
    color: "#9aa8c4",
    fontSize: 13,
    marginBottom: 4,
  },
  headerTitle: {
    color: "#eef3ff",
    fontSize: 28,
    fontWeight: "700",
  },
  avatarButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#172138",
  },
  body: {
    flex: 1,
  },
  scrollContainer: {
    paddingBottom: 16,
  },
  heroCard: {
    backgroundColor: "#182544",
    borderRadius: 18,
    padding: 18,
    marginBottom: 14,
  },
  heroTitle: {
    color: "#edf3ff",
    fontSize: 21,
    fontWeight: "700",
    marginBottom: 8,
  },
  heroText: {
    color: "#aab7d4",
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 16,
  },
  scanButton: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#9ec1ff",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  scanButtonText: {
    color: "#0f172a",
    fontWeight: "700",
    fontSize: 14,
  },
  statsRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 14,
  },
  statCard: {
    flex: 1,
    backgroundColor: "#101a31",
    borderRadius: 14,
    padding: 14,
  },
  statValue: {
    color: "#ebf2ff",
    fontSize: 24,
    fontWeight: "700",
    marginTop: 10,
    marginBottom: 4,
  },
  statTitle: {
    color: "#9fb0d3",
    fontSize: 13,
  },
  quickActionsCard: {
    backgroundColor: "#101a31",
    borderRadius: 16,
    padding: 16,
  },
  cardTitle: {
    color: "#e6eeff",
    fontSize: 16,
    fontWeight: "600",
    marginBottom: 14,
  },
  actionsColumn: {
    gap: 10,
  },
  actionButton: {
    backgroundColor: "#16233f",
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    gap: 8,
    flexDirection: "row",
  },
  actionLabel: {
    color: "#c7d9ff",
    fontSize: 13,
    fontWeight: "500",
  },
  previewCard: {
    backgroundColor: "#101a31",
    borderRadius: 16,
    padding: 16,
    marginTop: 14,
  },
  previewImage: {
    width: "100%",
    height: 200,
    borderRadius: 12,
    marginTop: 2,
  },
  previewMeta: {
    color: "#9fb0d3",
    fontSize: 12,
    marginTop: 10,
  },
  primaryActionButton: {
    marginTop: 12,
    backgroundColor: "#9ec1ff",
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  primaryActionText: {
    color: "#0f172a",
    fontSize: 14,
    fontWeight: "700",
  },
  outputCard: {
    backgroundColor: "#101a31",
    borderRadius: 16,
    padding: 16,
    marginTop: 14,
  },
  outputHeadline: {
    color: "#ecf2ff",
    fontSize: 15,
    fontWeight: "700",
    marginBottom: 6,
  },
  outputSubText: {
    color: "#9fb0d3",
    fontSize: 12,
    marginBottom: 10,
  },
  tagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 12,
  },
  tagChip: {
    backgroundColor: "#16233f",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  tagText: {
    color: "#bad2ff",
    fontSize: 11,
    fontWeight: "600",
  },
  outputSectionTitle: {
    color: "#dbe8ff",
    fontSize: 13,
    fontWeight: "700",
    marginTop: 8,
    marginBottom: 4,
  },
  outputBody: {
    color: "#b8c8e8",
    fontSize: 12,
    lineHeight: 18,
  },
  sectionDescription: {
    color: "#98a9c9",
    fontSize: 14,
    marginBottom: 12,
  },
  historyCard: {
    backgroundColor: "#101a31",
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  historyIconWrapper: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "#152447",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  historyTextWrapper: {
    flex: 1,
  },
  historyTitle: {
    color: "#e9f0ff",
    fontSize: 15,
    fontWeight: "600",
    marginBottom: 4,
  },
  historyMeta: {
    color: "#91a3c7",
    fontSize: 12,
  },
  bottomTab: {
    flexDirection: "row",
    backgroundColor: "#101a31",
    borderRadius: 14,
    padding: 6,
    marginTop: 8,
    marginBottom: 10,
    gap: 8,
  },
  tabButton: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  tabButtonActive: {
    backgroundColor: "#9ec1ff",
  },
  tabLabel: {
    color: "#7c8aa8",
    fontSize: 13,
    fontWeight: "500",
  },
  tabLabelActive: {
    color: "#111827",
    fontWeight: "700",
  },
});
