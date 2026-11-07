import manifest from "@/app/manifest";

describe("PWA Manifest", () => {
  const config = manifest();

  it("should have the correct application name", () => {
    expect(config.name).toBe("Fruit Traceability");
  });

  it("should have the correct short name", () => {
    expect(config.short_name).toBe("Fruit Traceability");
  });

  it("should have standalone display mode", () => {
    expect(config.display).toBe("standalone");
  });

  it("should have the correct start URL", () => {
    expect(config.start_url).toBe("/");
  });

  it("should have the correct scope", () => {
    expect(config.scope).toBe("/");
  });

  it("should contain three application icons", () => {
    expect(config.icons).toHaveLength(3);
  });

  it("should contain a maskable icon", () => {
    expect(
      config.icons?.some((icon) => icon.purpose === "maskable")
    ).toBe(true);
  });
});