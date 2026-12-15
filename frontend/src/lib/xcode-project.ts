// A synchronized source group lets Xcode include files added under App/.
export const xcodeProject = `// !$*UTF8*$!
{
	archiveVersion = 1;
	classes = {};
	objectVersion = 77;
	objects = {
		A00000000000000000000001 = {
			isa = PBXProject;
			buildConfigurationList = A0000000000000000000000A;
			developmentRegion = en;
			hasScannedForEncodings = 0;
			knownRegions = (en, Base);
			mainGroup = A00000000000000000000002;
			productRefGroup = A00000000000000000000004;
			projectDirPath = "";
			projectRoot = "";
			preferredProjectObjectVersion = 77;
			targets = (A00000000000000000000005);
		};
		A00000000000000000000002 = {
			isa = PBXGroup;
			children = (A00000000000000000000003, A00000000000000000000004);
			sourceTree = "<group>";
		};
		A00000000000000000000003 = {
			isa = PBXFileSystemSynchronizedRootGroup;
			explicitFileTypes = {};
			explicitFolders = ();
			path = App;
			sourceTree = "<group>";
		};
		A00000000000000000000004 = {
			isa = PBXGroup;
			children = (A00000000000000000000006);
			name = Products;
			sourceTree = "<group>";
		};
		A00000000000000000000005 = {
			isa = PBXNativeTarget;
			buildConfigurationList = A0000000000000000000000D;
			buildPhases = (A00000000000000000000007, A00000000000000000000008, A00000000000000000000009);
			buildRules = ();
			dependencies = ();
			fileSystemSynchronizedGroups = (A00000000000000000000003);
			name = SwiftLab;
			productName = SwiftLab;
			productReference = A00000000000000000000006;
			productType = "com.apple.product-type.application";
		};
		A00000000000000000000006 = {
			isa = PBXFileReference;
			explicitFileType = wrapper.application;
			includeInIndex = 0;
			path = SwiftLab.app;
			sourceTree = BUILT_PRODUCTS_DIR;
		};
		A00000000000000000000007 = {
			isa = PBXSourcesBuildPhase;
			buildActionMask = 2147483647;
			files = ();
			runOnlyForDeploymentPostprocessing = 0;
		};
		A00000000000000000000008 = {
			isa = PBXFrameworksBuildPhase;
			buildActionMask = 2147483647;
			files = ();
			runOnlyForDeploymentPostprocessing = 0;
		};
		A00000000000000000000009 = {
			isa = PBXResourcesBuildPhase;
			buildActionMask = 2147483647;
			files = ();
			runOnlyForDeploymentPostprocessing = 0;
		};
		A0000000000000000000000A = {
			isa = XCConfigurationList;
			buildConfigurations = (A0000000000000000000000B, A0000000000000000000000C);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		};
		A0000000000000000000000B = {
			isa = XCBuildConfiguration;
			buildSettings = { SDKROOT = iphoneos; IPHONEOS_DEPLOYMENT_TARGET = 17.0; SWIFT_OPTIMIZATION_LEVEL = "-Onone"; };
			name = Debug;
		};
		A0000000000000000000000C = {
			isa = XCBuildConfiguration;
			buildSettings = { SDKROOT = iphoneos; IPHONEOS_DEPLOYMENT_TARGET = 17.0; SWIFT_COMPILATION_MODE = wholemodule; };
			name = Release;
		};
		A0000000000000000000000D = {
			isa = XCConfigurationList;
			buildConfigurations = (A0000000000000000000000E, A0000000000000000000000F);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		};
		A0000000000000000000000E = {
			isa = XCBuildConfiguration;
			buildSettings = {
				CODE_SIGN_STYLE = Automatic;
				CURRENT_PROJECT_VERSION = 1;
				GENERATE_INFOPLIST_FILE = YES;
				INFOPLIST_KEY_UILaunchScreen_Generation = YES;
				MARKETING_VERSION = 1.0;
				PRODUCT_BUNDLE_IDENTIFIER = dev.swiftlab.starter;
				PRODUCT_NAME = "$(TARGET_NAME)";
				SWIFT_VERSION = 5.0;
				TARGETED_DEVICE_FAMILY = "1,2";
			};
			name = Debug;
		};
		A0000000000000000000000F = {
			isa = XCBuildConfiguration;
			buildSettings = {
				CODE_SIGN_STYLE = Automatic;
				CURRENT_PROJECT_VERSION = 1;
				GENERATE_INFOPLIST_FILE = YES;
				INFOPLIST_KEY_UILaunchScreen_Generation = YES;
				MARKETING_VERSION = 1.0;
				PRODUCT_BUNDLE_IDENTIFIER = dev.swiftlab.starter;
				PRODUCT_NAME = "$(TARGET_NAME)";
				SWIFT_VERSION = 5.0;
				TARGETED_DEVICE_FAMILY = "1,2";
			};
			name = Release;
		};
	};
	rootObject = A00000000000000000000001;
}
`;
