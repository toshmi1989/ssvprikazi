export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** Word плагини манифести: манзиллар сўров келган домендан олинади (қўлда ёзилмайди). */
export async function GET(req: Request) {
  const proto = req.headers.get("x-forwarded-proto") ?? "https";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "localhost";
  const base = esc(`${proto}://${host}`);
  const icons = (id: string) => `<bt:Image size="${id}" resid="Icon.${id}"/>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<OfficeApp xmlns="http://schemas.microsoft.com/office/appforoffice/1.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bt="http://schemas.microsoft.com/office/officeappbasictypes/1.0" xmlns:ov="http://schemas.microsoft.com/office/taskpaneappversionoverrides" xsi:type="TaskPaneApp">
  <Id>b4c1f0e2-6d1a-4c53-9e37-5a0f2c1d8a41</Id>
  <Version>1.0.0.0</Version>
  <ProviderName>Буйруқ</ProviderName>
  <DefaultLocale>en-US</DefaultLocale>
  <DisplayName DefaultValue="Буйруқ — Маслаҳатчи"/>
  <Description DefaultValue="Лойиҳани меъёрий база ва lex.uz бўйича текширади, изоҳларни керакли сўзларга Word изоҳи қилиб қўяди."/>
  <IconUrl DefaultValue="${base}/addin/icon-32.png"/>
  <HighResolutionIconUrl DefaultValue="${base}/addin/icon-64.png"/>
  <SupportUrl DefaultValue="${base}"/>
  <AppDomains>
    <AppDomain>${base}</AppDomain>
  </AppDomains>
  <Hosts>
    <Host Name="Document"/>
  </Hosts>
  <DefaultSettings>
    <SourceLocation DefaultValue="${base}/addin/taskpane.html"/>
  </DefaultSettings>
  <Permissions>ReadWriteDocument</Permissions>
  <VersionOverrides xmlns="http://schemas.microsoft.com/office/taskpaneappversionoverrides" xsi:type="VersionOverridesV1_0">
    <Hosts>
      <Host xsi:type="Document">
        <DesktopFormFactor>
          <ExtensionPoint xsi:type="PrimaryCommandSurface">
            <CustomTab id="Buyruq.Tab">
              <Group id="Buyruq.Group">
                <Label resid="Group.Label"/>
                <Icon>${icons("16")}${icons("32")}${icons("80")}</Icon>
                <Control xsi:type="Button" id="Buyruq.Open">
                  <Label resid="Button.Label"/>
                  <Supertip>
                    <Title resid="Button.Label"/>
                    <Description resid="Button.Tip"/>
                  </Supertip>
                  <Icon>${icons("16")}${icons("32")}${icons("80")}</Icon>
                  <Action xsi:type="ShowTaskpane">
                    <TaskpaneId>BuyruqPane</TaskpaneId>
                    <SourceLocation resid="Taskpane.Url"/>
                  </Action>
                </Control>
              </Group>
              <Label resid="Tab.Label"/>
            </CustomTab>
          </ExtensionPoint>
        </DesktopFormFactor>
      </Host>
    </Hosts>
    <Resources>
      <bt:Images>
        <bt:Image id="Icon.16" DefaultValue="${base}/addin/icon-16.png"/>
        <bt:Image id="Icon.32" DefaultValue="${base}/addin/icon-32.png"/>
        <bt:Image id="Icon.80" DefaultValue="${base}/addin/icon-80.png"/>
      </bt:Images>
      <bt:Urls>
        <bt:Url id="Taskpane.Url" DefaultValue="${base}/addin/taskpane.html"/>
      </bt:Urls>
      <bt:ShortStrings>
        <bt:String id="Tab.Label" DefaultValue="Буйруқ"/>
        <bt:String id="Group.Label" DefaultValue="Маслаҳатчи"/>
        <bt:String id="Button.Label" DefaultValue="Рецензия"/>
      </bt:ShortStrings>
      <bt:LongStrings>
        <bt:String id="Button.Tip" DefaultValue="Лойиҳани текшириш ва изоҳларни ҳужжатга қўйиш"/>
      </bt:LongStrings>
    </Resources>
  </VersionOverrides>
</OfficeApp>
`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "no-store" } });
}
